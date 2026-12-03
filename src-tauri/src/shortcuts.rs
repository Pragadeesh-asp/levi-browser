//! Browser shortcuts that keep working while a website has keyboard focus.
//!
//! Pages are separate native WebView2 views, so the toolbar never sees their key
//! presses. WebView2 raises `AcceleratorKeyPressed` on the page's controller before the
//! page handles a key; for the browser's own shortcuts we mark the key handled, focus
//! the toolbar, and tell it which shortcut was pressed. Every other key reaches the page
//! untouched. Not a global hotkey: it only fires while a LEVI Browser page is focused.

/// Virtual-key codes (Win32) for the letters used below.
const VK_A: u32 = 0x41;
const VK_D: u32 = 0x44;
const VK_F: u32 = 0x46;
const VK_H: u32 = 0x48;
const VK_L: u32 = 0x4C;
const VK_O: u32 = 0x4F;
const VK_T: u32 = 0x54;
const VK_W: u32 = 0x57;

/// Maps a key press to a toolbar shortcut name, or None to let the page have it.
pub fn shortcut_for(virtual_key: u32, ctrl: bool, shift: bool, alt: bool) -> Option<&'static str> {
    if !ctrl || alt {
        return None;
    }
    match (virtual_key, shift) {
        // Microsoft PC Manager can own Ctrl+Shift+A for all of Windows, so F is advertised.
        (VK_A | VK_F, true) => Some("tab-search"),
        (VK_O, true) => Some("bookmarks"),
        (VK_H, false) => Some("history"),
        (VK_D, false) => Some("bookmark"),
        (VK_L, false) => Some("address"),
        (VK_T, false) => Some("new-tab"),
        (VK_W, false) => Some("close-tab"),
        _ => None,
    }
}

#[cfg(windows)]
pub fn install(app: &tauri::AppHandle, content: &tauri::Webview, chrome_label: String) {
    use tauri::{Emitter, Manager};
    use webview2_com::AcceleratorKeyPressedEventHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_KEY_EVENT_KIND, COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN,
        COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_MENU, VK_SHIFT};

    let app = app.clone();
    let result = content.with_webview(move |platform| {
        let controller = platform.controller();
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
            let mut key = 0u32;
            unsafe {
                args.KeyEventKind(&mut kind)?;
                args.VirtualKey(&mut key)?;
            }
            if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                && kind != COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN
            {
                return Ok(());
            }
            let down = |vk: u16| unsafe { GetKeyState(vk as i32) } < 0;
            let Some(name) =
                shortcut_for(key, down(VK_CONTROL.0), down(VK_SHIFT.0), down(VK_MENU.0))
            else {
                return Ok(());
            };
            unsafe { args.SetHandled(true)? };
            if let Some(chrome) = app.get_webview(&chrome_label) {
                let _ = chrome.set_focus();
            }
            let _ = app.emit_to(
                tauri::EventTarget::webview(chrome_label.clone()),
                "browser:shortcut",
                name,
            );
            Ok(())
        }));
        let mut token = 0i64;
        if let Err(error) = unsafe { controller.add_AcceleratorKeyPressed(&handler, &mut token) } {
            log::warn!("page shortcuts unavailable: {error}");
        }
    });
    if let Err(error) = result {
        log::warn!("page shortcuts unavailable: {error}");
    }
}

#[cfg(not(windows))]
pub fn install(_app: &tauri::AppHandle, _content: &tauri::Webview, _chrome_label: String) {}

#[cfg(test)]
mod tests {
    use super::shortcut_for;

    #[test]
    fn maps_only_the_browser_shortcuts() {
        assert_eq!(shortcut_for(0x41, true, true, false), Some("tab-search"));
        assert_eq!(shortcut_for(0x48, true, false, false), Some("history"));
        assert_eq!(shortcut_for(0x44, true, false, false), Some("bookmark"));
        assert_eq!(shortcut_for(0x4F, true, true, false), Some("bookmarks"));
        assert_eq!(shortcut_for(0x4C, true, false, false), Some("address"));
        assert_eq!(shortcut_for(0x54, true, false, false), Some("new-tab"));
        assert_eq!(shortcut_for(0x57, true, false, false), Some("close-tab"));
    }

    #[test]
    fn leaves_everything_else_to_the_page() {
        assert_eq!(shortcut_for(0x46, true, true, false), Some("tab-search"));
        assert_eq!(shortcut_for(0x46, true, false, false), None);
        assert_eq!(
            shortcut_for(0x41, true, false, false),
            None,
            "Ctrl+A selects all in the page"
        );
        assert_eq!(
            shortcut_for(0x48, false, false, false),
            None,
            "plain H types"
        );
        assert_eq!(
            shortcut_for(0x44, true, false, true),
            None,
            "Ctrl+Alt combos are the page's (AltGr)"
        );
        assert_eq!(
            shortcut_for(0x43, true, false, false),
            None,
            "Ctrl+C copies"
        );
        assert_eq!(
            shortcut_for(0x56, true, false, false),
            None,
            "Ctrl+V pastes"
        );
    }
}
