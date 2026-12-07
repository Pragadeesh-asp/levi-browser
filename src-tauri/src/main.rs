#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::{collections::HashSet, fs, path::PathBuf, sync::Mutex};
use tauri::webview::NewWindowResponse;
use tauri::{
    webview::WebviewBuilder, AppHandle, Emitter, Manager, Webview, WebviewUrl, WindowBuilder,
};
use url::Url;

#[allow(dead_code)] // Registry operations are intentionally model-only until Mission 002B.1b.
mod tabs;
use tabs::BrowserRegistry;
mod profiles;
use profiles::{BrowserProfile, ProfileStore};
mod ecosystem;
mod library;
mod limits;
mod shortcuts;
use ecosystem::LaunchQueue;
use library::LibraryStore;

/// Tab strip (40px) plus address row (50px); must match levi-carbon.css.
/// Tab strip (46) + toolbar (56) drawn by the chrome webview; pages start below it.
/// Must match `src/neo/chrome.css`.
const CHROME_HEIGHT: f64 = 102.0;
/// Pages are inset this far from the sides and bottom of a window that is not maximised,
/// so the Space-coloured frame shows and the window's resize edges stay clear of the page.
const FRAME: f64 = 4.0;

/// Where a page sits inside a window of the given logical size: (x, y, width, height).
fn content_bounds(width: f64, height: f64, maximized: bool) -> (f64, f64, f64, f64) {
    let frame = if maximized { 0.0 } else { FRAME };
    (
        frame,
        CHROME_HEIGHT,
        (width - 2.0 * frame).max(100.0),
        (height - CHROME_HEIGHT - frame).max(100.0),
    )
}
const INITIAL_WIDTH: f64 = 1120.0;
const INITIAL_HEIGHT: f64 = 760.0;

fn navigation_log(event: &str, profile_id: &str, details: &str) {
    // Never record URL paths, queries or page content. Success events can name
    // a website host (url_log_fields), so they log at debug level, which the
    // log file drops; *_failed events carry error text only and are warnings.
    let level = if event.ends_with("_failed") {
        log::Level::Warn
    } else {
        log::Level::Debug
    };
    log::log!(
        level,
        "[LEVI_DIAG] event={event} profile={profile_id} {details}"
    );
}

/// Console plus rotating files in the app log folder
/// (%LOCALAPPDATA%\com.levi.browser.foundation\logs on Windows). Debug builds
/// also print navigation diagnostics to the console; the file keeps info and
/// above only, so visited hosts never land on disk.
fn log_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};
    let own_level = if cfg!(debug_assertions) {
        log::LevelFilter::Debug
    } else {
        log::LevelFilter::Info
    };
    tauri_plugin_log::Builder::new()
        .targets([
            Target::new(TargetKind::Stdout),
            Target::new(TargetKind::LogDir { file_name: None })
                .filter(|metadata| metadata.level() <= log::Level::Info),
        ])
        .level(log::LevelFilter::Info)
        .level_for("levi_browser_foundation", own_level)
        .max_file_size(5 * 1024 * 1024)
        .rotation_strategy(RotationStrategy::KeepSome(5))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .build()
}

fn url_log_fields(url: &Url) -> String {
    format!(
        "scheme={} host={}",
        url.scheme(),
        url.host_str().unwrap_or("unknown")
    )
}

#[derive(Default)]
struct NavigationStore {
    registry: Mutex<BrowserRegistry>,
    closing_profiles: Mutex<std::collections::HashSet<String>>,
    resize_profiles: Mutex<HashSet<String>>,
    native_ops: tokio::sync::Mutex<()>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct NavigationState {
    current_url: Option<String>,
    entries: Vec<String>,
    index: Option<usize>,
    is_loading: bool,
    error: Option<String>,
    pending_history_index: Option<usize>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProfileNavigationEvent<'a> {
    profile_id: &'a str,
    state: &'a NavigationState,
}

impl From<tabs::TabNavigation> for NavigationState {
    fn from(value: tabs::TabNavigation) -> Self {
        Self {
            current_url: value.current_url,
            entries: value.entries,
            index: value.index,
            is_loading: value.loading,
            error: value.error,
            pending_history_index: value.pending_history_index,
        }
    }
}

impl NavigationStore {
    fn reset_profile(&self, profile_id: &str) {
        if let Ok(mut registry) = self.registry.lock() {
            registry.remove_profile(profile_id);
        }
    }

    fn state_or_default(&self, profile_id: &str) -> NavigationState {
        self.registry
            .lock()
            .ok()
            .and_then(|registry| registry.active_navigation(profile_id).cloned())
            .map(NavigationState::from)
            .unwrap_or_default()
    }

    fn ensure_profile(&self, profile_id: &str) -> Result<(), String> {
        let (window, chrome, _) = browser_labels(profile_id)?;
        self.registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
            .open_profile_generated(profile_id, window, chrome)?;
        Ok(())
    }

    #[cfg(test)]
    fn with_active_navigation<R>(
        &self,
        profile_id: &str,
        update: impl FnOnce(&mut tabs::TabNavigation) -> R,
    ) -> Option<R> {
        let mut registry = self.registry.lock().ok()?;
        registry.active_navigation_mut(profile_id).map(update)
    }

    fn mark_closing(&self, profile_id: &str) -> Result<(), String> {
        if let Ok(mut registry) = self.registry.lock() {
            if registry.profile(profile_id).is_some() {
                registry.begin_profile_close(profile_id)?;
            }
        }
        self.closing_profiles
            .lock()
            .map_err(|_| "Profile lifecycle state is unavailable.".to_owned())?
            .insert(profile_id.to_owned());
        Ok(())
    }

    fn is_closing(&self, profile_id: &str) -> Result<bool, String> {
        self.closing_profiles
            .lock()
            .map(|profiles| profiles.contains(profile_id))
            .map_err(|_| "Profile lifecycle state is unavailable.".to_owned())
    }

    fn finish_close(&self, profile_id: &str) {
        // Clear navigation before opening the lifecycle gate for a future window.
        self.reset_profile(profile_id);
        if let Ok(mut profiles) = self.closing_profiles.lock() {
            profiles.remove(profile_id);
        }
        if let Ok(mut profiles) = self.resize_profiles.lock() {
            profiles.remove(profile_id);
        }
    }

    fn cancel_close(&self, profile_id: &str) {
        if let Ok(mut registry) = self.registry.lock() {
            registry.cancel_profile_close(profile_id);
        }
        if let Ok(mut profiles) = self.closing_profiles.lock() {
            profiles.remove(profile_id);
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProfileLaunch {
    profile_id: String,
    window_label: String,
    data_directory: String,
    reused_window: bool,
}

fn profile_details(app: &AppHandle, profile_id: &str) -> Result<(String, PathBuf), String> {
    let profile = app.state::<ProfileStore>().get(profile_id)?;
    if !valid_profile_id(profile_id) {
        return Err("That browser profile identifier is invalid.".into());
    }
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "Could not resolve LEVI Browser local data directory.".to_owned())?
        .join(if matches!(profile_id, "alpha" | "beta") {
            "profile-isolation-lab"
        } else {
            "profiles"
        })
        .join(&profile.id);
    Ok((format!("profile-{}", profile.id), path))
}

fn valid_profile_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .chars()
            .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
}

fn browser_labels(profile_id: &str) -> Result<(String, String, String), String> {
    if !valid_profile_id(profile_id) {
        return Err("That browser profile identifier is invalid.".into());
    }
    Ok((
        format!("browser-{profile_id}"),
        format!("chrome-{profile_id}"),
        format!("content-{profile_id}"),
    ))
}

fn require_profile_chrome(webview: &Webview, profile_id: &str) -> Result<(), String> {
    let (_, expected_chrome, _) = browser_labels(profile_id)?;
    if webview.label() == expected_chrome {
        Ok(())
    } else {
        Err("Browser controls can only be used by their matching local browser chrome.".into())
    }
}

fn require_local_shell(webview: &Webview, profile_id: Option<&str>) -> Result<(), String> {
    if webview.label() == "main"
        || profile_id
            .and_then(|id| browser_labels(id).ok())
            .is_some_and(|(_, chrome, _)| chrome == webview.label())
    {
        Ok(())
    } else {
        Err("This browser action is not available to website content.".into())
    }
}

fn emit_state(app: &AppHandle, profile_id: &str, state: &NavigationState) {
    let Ok((_, chrome_label, _)) = browser_labels(profile_id) else {
        return;
    };
    match app.emit_to(
        tauri::EventTarget::webview(chrome_label),
        "browser:navigation-state",
        ProfileNavigationEvent { profile_id, state },
    ) {
        Ok(()) => navigation_log(
            "address_state_event_emitted",
            profile_id,
            &format!(
                "has_url={} loading={} error_present={}",
                state.current_url.is_some(),
                state.is_loading,
                state.error.is_some()
            ),
        ),
        Err(error) => navigation_log(
            "address_state_event_emit_failed",
            profile_id,
            &format!("error={error}"),
        ),
    }
}

fn emit_tabs_state(app: &AppHandle, profile_id: &str) {
    let state = app.state::<NavigationStore>();
    let snapshot = state
        .registry
        .lock()
        .ok()
        .and_then(|registry| registry.profile_tabs_snapshot(profile_id).ok());
    if let Some(snapshot) = snapshot {
        let open_pages: Vec<String> = snapshot
            .tabs
            .iter()
            .filter_map(|tab| tab.current_url.clone())
            .collect();
        if let Some(library) = app.try_state::<LibraryStore>() {
            let _ = library.set_session(profile_id, &open_pages);
        }
        if let Ok((_, chrome, _)) = browser_labels(profile_id) {
            let _ = app.emit_to(
                tauri::EventTarget::webview(chrome),
                "browser:tabs-state",
                snapshot,
            );
        }
    }
}

fn navigation_state_for(app: &AppHandle, profile_id: &str, tab_id: &str) -> NavigationState {
    app.state::<NavigationStore>()
        .registry
        .lock()
        .ok()
        .and_then(|registry| registry.navigation_snapshot(profile_id, tab_id).ok())
        .map(NavigationState::from)
        .unwrap_or_default()
}

fn set_tab_loading(
    app: &AppHandle,
    profile_id: &str,
    tab_id: &str,
    generation: u64,
    loading: bool,
) {
    let store = app.state::<NavigationStore>();
    let updated = store
        .registry
        .lock()
        .ok()
        .and_then(|mut registry| {
            registry
                .navigation_mut_generation(profile_id, tab_id, generation)
                .map(|state| state.loading = loading)
        })
        .is_some();
    if updated {
        emit_tabs_state(app, profile_id);
        let active = app
            .state::<NavigationStore>()
            .registry
            .lock()
            .ok()
            .and_then(|registry| {
                registry
                    .profile(profile_id)
                    .map(|p| p.active_tab_id.clone())
            });
        if active.as_deref() == Some(tab_id) {
            emit_state(
                app,
                profile_id,
                &navigation_state_for(app, profile_id, tab_id),
            );
        }
    }
}

fn push_tab_navigation(
    app: &AppHandle,
    profile_id: &str,
    tab_id: &str,
    generation: u64,
    url: &Url,
) {
    let value = url.to_string();
    let updated = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .ok()
        .and_then(|mut registry| {
            registry
                .navigation_mut_generation(profile_id, tab_id, generation)
                .map(|state| {
                    if let Some(history_index) = state.pending_history_index.take() {
                        state.index = Some(history_index);
                    } else if state.current_url.as_deref() != Some(&value) {
                        if let Some(index) = state.index {
                            state.entries.truncate(index + 1);
                        }
                        state.entries.push(value.clone());
                        state.index = Some(state.entries.len() - 1);
                    }
                    state.current_url = Some(value);
                    state.error = None;
                })
        })
        .is_some();
    if updated {
        emit_tabs_state(app, profile_id);
        let active = app
            .state::<NavigationStore>()
            .registry
            .lock()
            .ok()
            .and_then(|registry| {
                registry
                    .profile(profile_id)
                    .map(|p| p.active_tab_id.clone())
            });
        if active.as_deref() == Some(tab_id) {
            emit_state(
                app,
                profile_id,
                &navigation_state_for(app, profile_id, tab_id),
            );
        }
    }
}

fn navigation_state(app: &AppHandle, profile_id: &str) -> NavigationState {
    app.state::<NavigationStore>().state_or_default(profile_id)
}

fn browser_window_on_main_thread(
    app: AppHandle,
    profile_id: String,
) -> Result<ProfileLaunch, String> {
    if app.state::<NavigationStore>().is_closing(&profile_id)? {
        return Err(format!(
            "Profile {} is still closing. Wait a moment, then open it again.",
            profile_id.to_uppercase()
        ));
    }
    let (profile_label, directory) = profile_details(&app, &profile_id)?;
    let (window_label, chrome_label, _) = browser_labels(&profile_id)?;
    fs::create_dir_all(&directory)
        .map_err(|_| "Could not create the isolated profile data directory.".to_owned())?;

    if let Some(window) = app.get_window(&window_label) {
        window
            .show()
            .map_err(|_| "Could not show the existing browser window.".to_owned())?;
        window
            .set_focus()
            .map_err(|_| "Could not focus the existing browser window.".to_owned())?;
        app.state::<NavigationStore>().ensure_profile(&profile_id)?;
        register_resize_handler(&app, &profile_id)?;
        emit_tabs_state(&app, &profile_id);
        return Ok(ProfileLaunch {
            profile_id,
            window_label,
            data_directory: directory.display().to_string(),
            reused_window: true,
        });
    }

    // No Windows title bar: the tab strip carries the window controls and the Space colour.
    // Ctrl+L is handled by the toolbar itself and by the page shortcut hook.
    let window = WindowBuilder::new(&app, &window_label)
        .title(format!(
            "LEVI BROWSER — Profile {}",
            profile_id.to_uppercase()
        ))
        .inner_size(INITIAL_WIDTH, INITIAL_HEIGHT)
        .min_inner_size(840.0, 560.0)
        .decorations(false)
        .shadow(true)
        .build()
        .map_err(|_| "Could not create the native browser window.".to_owned())?;

    let lifecycle_app = app.clone();
    let lifecycle_profile = profile_id.clone();
    let lifecycle_window_label = window_label.clone();
    window.on_window_event(move |event| match event {
        tauri::WindowEvent::CloseRequested { .. } => {
            let _ = lifecycle_app
                .state::<NavigationStore>()
                .mark_closing(&lifecycle_profile);
        }
        tauri::WindowEvent::Destroyed => {
            lifecycle_app
                .state::<NavigationStore>()
                .finish_close(&lifecycle_profile);
            navigation_log(
                "profile_window_destroyed_state_cleared",
                &lifecycle_profile,
                &format!("window={lifecycle_window_label}"),
            );
        }
        _ => {}
    });

    #[cfg(debug_assertions)]
    let chrome_url = WebviewUrl::External(
        format!("http://127.0.0.1:4173/browser-profile.html?profile={profile_id}")
            .parse()
            .map_err(|_| "Could not construct the local browser chrome URL.".to_owned())?,
    );
    #[cfg(not(debug_assertions))]
    let chrome_url = WebviewUrl::App(format!("browser-profile.html?profile={profile_id}").into());

    window
        .add_child(
            WebviewBuilder::new(&chrome_label, chrome_url),
            tauri::LogicalPosition::new(0.0, 0.0),
            tauri::LogicalSize::new(INITIAL_WIDTH, INITIAL_HEIGHT),
        )
        .map_err(|_| "Could not create the browser address-bar surface.".to_owned())?;

    // The content webview is created only after a validated navigation request. This
    // leaves the chrome's empty state visible and keeps website content capability-free.
    let _ = profile_label;
    window
        .show()
        .map_err(|_| "Could not show the browser window.".to_owned())?;
    app.state::<NavigationStore>().ensure_profile(&profile_id)?;
    register_resize_handler(&app, &profile_id)?;
    emit_tabs_state(&app, &profile_id);

    Ok(ProfileLaunch {
        profile_id,
        window_label,
        data_directory: directory.display().to_string(),
        reused_window: false,
    })
}

#[tauri::command]
async fn open_profile(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    current_profile_id: Option<String>,
) -> Result<ProfileLaunch, String> {
    require_local_shell(&webview, current_profile_id.as_deref())?;
    open_profile_window(app, profile_id).await
}

/// Opens (or focuses) a Space's window on the UI thread. Shared by the
/// `open_profile` command and by `--space/--open` launch requests.
async fn open_profile_window(app: AppHandle, profile_id: String) -> Result<ProfileLaunch, String> {
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let main_app = app.clone();
    app.run_on_main_thread(move || {
        let _ = sender.send(browser_window_on_main_thread(main_app, profile_id));
    })
    .map_err(|_| "Could not schedule the browser window on the Windows UI thread.".to_owned())?;
    receiver
        .await
        .map_err(|_| "The browser window operation ended before returning a result.".to_owned())?
}

fn resolve_address(input: &str, search_template: &str) -> Result<Url, String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("Enter a website address or search query.".into());
    }

    let candidate = if input.contains("://") {
        let parsed = Url::parse(input).map_err(|_| "That address is malformed.".to_owned())?;
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err("Only HTTP and HTTPS website addresses are supported.".into());
        }
        if parsed.host_str().is_none() {
            return Err("Enter a valid HTTP or HTTPS website address.".into());
        }
        return Ok(parsed);
    } else if input.chars().any(char::is_whitespace) || !looks_like_domain(input) {
        let encoded = url::form_urlencoded::byte_serialize(input.as_bytes()).collect::<String>();
        let target = search_template.replace("{query}", &encoded);
        let parsed =
            Url::parse(&target).map_err(|_| "The configured search URL is invalid.".to_owned())?;
        if parsed.scheme() != "https" || parsed.host_str().is_none() {
            return Err("The configured search URL must use a valid HTTPS address.".into());
        }
        return Ok(parsed);
    } else {
        format!("https://{input}")
    };

    let parsed =
        Url::parse(&candidate).map_err(|_| "Enter a valid domain or search query.".to_owned())?;
    if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
        return Err("Enter a valid HTTP or HTTPS website address.".into());
    }
    Ok(parsed)
}

fn looks_like_domain(input: &str) -> bool {
    let host_or_host_path = input.split('/').next().unwrap_or_default();
    host_or_host_path == "localhost"
        || host_or_host_path.starts_with("localhost:")
        || host_or_host_path.contains('.')
        || host_or_host_path.contains(':')
        || host_or_host_path.parse::<std::net::IpAddr>().is_ok()
}

fn register_resize_handler(app: &AppHandle, profile_id: &str) -> Result<(), String> {
    let (window_label, chrome_label, _) = browser_labels(profile_id)?;
    let window = app
        .get_window(&window_label)
        .ok_or_else(|| "The profile window is unavailable.".to_owned())?;
    let inserted = app
        .state::<NavigationStore>()
        .resize_profiles
        .lock()
        .map_err(|_| "Browser resize state is unavailable.".to_owned())?
        .insert(profile_id.to_owned());
    if !inserted {
        return Ok(());
    }
    let resize_app = app.clone();
    let resize_profile = profile_id.to_owned();
    window.on_window_event(move |event| {
        let tauri::WindowEvent::Resized(physical) = event else {
            return;
        };
        let scale = resize_app
            .get_window(&window_label)
            .and_then(|win| win.scale_factor().ok())
            .unwrap_or(1.0);
        let width = physical.width as f64 / scale;
        let height = physical.height as f64 / scale;
        if let Some(chrome) = resize_app.get_webview(&chrome_label) {
            let _ = chrome.set_size(tauri::LogicalSize::new(width, height));
        }
        let maximized = resize_app
            .get_window(&window_label)
            .and_then(|win| win.is_maximized().ok())
            .unwrap_or(false);
        let (x, y, page_width, page_height) = content_bounds(width, height, maximized);
        let labels = resize_app
            .state::<NavigationStore>()
            .registry
            .lock()
            .ok()
            .and_then(|registry| registry.profile_tabs_snapshot(&resize_profile).ok())
            .map(|snapshot| {
                snapshot
                    .tabs
                    .into_iter()
                    .map(|tab| (tab.webview_label, tab.lifecycle == "ready"))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        for (label, ready) in labels {
            if ready {
                if let Some(content) = resize_app.get_webview(&label) {
                    let _ = content.set_position(tauri::LogicalPosition::new(x, y));
                    let _ = content.set_size(tauri::LogicalSize::new(page_width, page_height));
                }
            }
        }
    });
    Ok(())
}

fn ensure_content_webview(
    app: &AppHandle,
    profile_id: &str,
    tab_id: &str,
    url: Url,
) -> Result<String, String> {
    let (window_label, _, _) = browser_labels(profile_id)?;
    let (_, directory) = profile_details(app, profile_id)?;
    fs::create_dir_all(&directory)
        .map_err(|_| "Could not create the isolated profile data directory.".to_owned())?;
    let window = app
        .get_window(&window_label)
        .ok_or_else(|| "Open this isolated browser profile before navigating.".to_owned())?;
    let size = window
        .inner_size()
        .map_err(|_| "Could not read browser window size.".to_owned())?;
    let scale = window
        .scale_factor()
        .map_err(|_| "Could not read browser window scaling.".to_owned())?;
    let width = size.width as f64 / scale;
    let height = size.height as f64 / scale;
    let (page_x, page_y, page_width, page_height) =
        content_bounds(width, height, window.is_maximized().unwrap_or(false));
    let reservation = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .reserve_creation(profile_id, tab_id)?;
    navigation_log(
        "content_webview_creation_requested",
        profile_id,
        &format!(
            "tab={} label={} {}",
            reservation.tab_id,
            reservation.webview_label,
            url_log_fields(&url)
        ),
    );
    if let Some(orphan) = app.get_webview(&reservation.webview_label) {
        let _ = orphan.close();
        let _ = app
            .state::<NavigationStore>()
            .registry
            .lock()
            .map(|mut registry| registry.complete_creation(profile_id, &reservation, false));
        return Err("A stale native tab surface was found and closed. Retry navigation.".into());
    }
    let app_navigation = app.clone();
    let profile_navigation = profile_id.to_owned();
    let tab_navigation = reservation.tab_id.clone();
    let generation_navigation = reservation.generation;
    let app_load = app.clone();
    let profile_load = profile_id.to_owned();
    let tab_load = reservation.tab_id.clone();
    let generation_load = reservation.generation;
    let app_title = app.clone();
    let profile_title = profile_id.to_owned();
    let tab_title = reservation.tab_id.clone();
    let generation_title = reservation.generation;
    let builder = WebviewBuilder::new(&reservation.webview_label, WebviewUrl::External(url))
        .data_directory(directory)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_navigation(move |target| {
            if matches!(target.scheme(), "http" | "https") {
                push_tab_navigation(
                    &app_navigation,
                    &profile_navigation,
                    &tab_navigation,
                    generation_navigation,
                    target,
                );
                true
            } else {
                let updated = app_navigation
                    .state::<NavigationStore>()
                    .registry
                    .lock()
                    .ok()
                    .is_some_and(|mut registry| {
                        if let Some(state) = registry.navigation_mut_generation(
                            &profile_navigation,
                            &tab_navigation,
                            generation_navigation,
                        ) {
                            state.error = Some(
                                "Navigation was blocked: only HTTP and HTTPS pages are allowed."
                                    .into(),
                            );
                            true
                        } else {
                            false
                        }
                    });
                if updated {
                    emit_tabs_state(&app_navigation, &profile_navigation);
                    let active = app_navigation
                        .state::<NavigationStore>()
                        .registry
                        .lock()
                        .ok()
                        .and_then(|registry| {
                            registry
                                .profile(&profile_navigation)
                                .map(|p| p.active_tab_id.clone())
                        });
                    if active.as_deref() == Some(tab_navigation.as_str()) {
                        emit_state(
                            &app_navigation,
                            &profile_navigation,
                            &navigation_state_for(
                                &app_navigation,
                                &profile_navigation,
                                &tab_navigation,
                            ),
                        );
                    }
                }
                false
            }
        })
        .on_page_load(move |_webview, payload| {
            let loading = matches!(payload.event(), tauri::webview::PageLoadEvent::Started);
            set_tab_loading(
                &app_load,
                &profile_load,
                &tab_load,
                generation_load,
                loading,
            );
            if !loading {
                if let Ok(target) = payload.url().to_string().parse::<Url>() {
                    push_tab_navigation(
                        &app_load,
                        &profile_load,
                        &tab_load,
                        generation_load,
                        &target,
                    );
                    if let Err(error) = app_load
                        .state::<LibraryStore>()
                        .record_visit(&profile_load, target.as_str())
                    {
                        log::warn!("history not recorded: {error}");
                    }
                    // The title usually changes before the load finishes, when there was no
                    // visit to name yet; name it now.
                    let title = app_load
                        .state::<NavigationStore>()
                        .registry
                        .lock()
                        .ok()
                        .and_then(|registry| registry.tab_snapshot(&profile_load, &tab_load).ok())
                        .and_then(|tab| tab.title);
                    if let Some(title) = title {
                        let _ = app_load.state::<LibraryStore>().set_title(
                            &profile_load,
                            target.as_str(),
                            &title,
                        );
                    }
                }
            }
        })
        .on_document_title_changed(move |_webview, title| {
            let history_title = title.clone();
            let updated = app_title
                .state::<NavigationStore>()
                .registry
                .lock()
                .ok()
                .is_some_and(|mut registry| {
                    registry.set_title_generation(
                        &profile_title,
                        &tab_title,
                        generation_title,
                        title,
                    )
                });
            if updated {
                emit_tabs_state(&app_title, &profile_title);
                let url = app_title
                    .state::<NavigationStore>()
                    .registry
                    .lock()
                    .ok()
                    .and_then(|registry| registry.tab_snapshot(&profile_title, &tab_title).ok())
                    .and_then(|tab| tab.current_url);
                if let Some(url) = url {
                    let _ = app_title.state::<LibraryStore>().set_title(
                        &profile_title,
                        &url,
                        &history_title,
                    );
                }
            }
        });
    if let Err(error) = window.add_child(
        builder,
        tauri::LogicalPosition::new(page_x, page_y),
        tauri::LogicalSize::new(page_width, page_height),
    ) {
        let _ = app
            .state::<NavigationStore>()
            .registry
            .lock()
            .map(|mut registry| registry.complete_creation(profile_id, &reservation, false));
        if let Some(orphan) = app.get_webview(&reservation.webview_label) {
            let _ = orphan.close();
        }
        navigation_log(
            "content_webview_creation_failed",
            profile_id,
            &format!("stage=add_child error={error}"),
        );
        return Err("Could not create the isolated website WebView2 surface.".to_owned());
    }
    let Some(content) = app.get_webview(&reservation.webview_label) else {
        let _ = app
            .state::<NavigationStore>()
            .registry
            .lock()
            .map(|mut registry| registry.complete_creation(profile_id, &reservation, false));
        return Err("The native tab was not registered after creation. Retry navigation.".into());
    };
    if let Ok((_, chrome_label, _)) = browser_labels(profile_id) {
        shortcuts::install(app, &content, chrome_label);
    }
    let active_id = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .ok()
        .and_then(|registry| {
            registry
                .profile_tabs_snapshot(profile_id)
                .ok()
                .map(|snapshot| snapshot.active_tab_id)
        });
    if active_id.as_deref() != Some(tab_id) {
        if let Err(error) = content.hide() {
            let _ = content.close();
            let _ = app
                .state::<NavigationStore>()
                .registry
                .lock()
                .map(|mut registry| registry.complete_creation(profile_id, &reservation, false));
            return Err(format!(
                "The inactive website surface could not be hidden: {error}"
            ));
        }
    } else if let Err(error) = content.show() {
        let _ = content.close();
        let _ = app
            .state::<NavigationStore>()
            .registry
            .lock()
            .map(|mut registry| registry.complete_creation(profile_id, &reservation, false));
        return Err(format!("The website surface could not be shown: {error}"));
    }
    let completed = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .complete_creation(profile_id, &reservation, true);
    if !completed {
        if let Some(orphan) = app.get_webview(&reservation.webview_label) {
            let _ = orphan.close();
        }
        return Err("The tab closed before its website surface finished creating.".into());
    }
    register_resize_handler(app, profile_id)?;
    emit_tabs_state(app, profile_id);
    navigation_log(
        "content_webview_creation_succeeded",
        profile_id,
        &format!("tab={} label={}", tab_id, reservation.webview_label),
    );
    Ok(reservation.webview_label)
}

#[tauri::command]
async fn browser_navigate(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    tab_id: String,
    input: String,
    search_template: String,
) -> Result<String, String> {
    navigation_log(
        "navigation_command_invoked",
        &profile_id,
        "source=browser_chrome",
    );
    require_profile_chrome(&webview, &profile_id)?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let target = resolve_address(&input, &search_template).map_err(|error| {
        navigation_log(
            "url_validation_failed",
            &profile_id,
            &format!("error={error}"),
        );
        error
    })?;
    navigation_log(
        "url_validation_succeeded",
        &profile_id,
        &url_log_fields(&target),
    );
    let (label, lifecycle, is_active, generation) = {
        let store = app.state::<NavigationStore>();
        let registry = store
            .registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?;
        let profile = registry
            .profile(&profile_id)
            .ok_or_else(|| "Open this profile before navigating.".to_owned())?;
        let tab = profile
            .tabs
            .get(&tab_id)
            .ok_or_else(|| "The selected tab does not belong to this profile.".to_owned())?;
        (
            tab.webview_label.clone(),
            tab.lifecycle,
            profile.active_tab_id == tab_id,
            tab.generation,
        )
    };
    match lifecycle {
        tabs::TabLifecycle::Ready => {
            let content = app.get_webview(&label).ok_or_else(|| {
                "This tab's native website surface is unavailable. Create a new tab and retry."
                    .to_owned()
            })?;
            if is_active {
                content
                    .show()
                    .map_err(|_| "The selected website surface could not be shown.".to_owned())?;
            }
            content
                .navigate(target.clone())
                .map_err(|_| "The website navigation request could not be sent.".to_owned())?;
            set_tab_loading(&app, &profile_id, &tab_id, generation, true);
        }
        tabs::TabLifecycle::Empty => {
            ensure_content_webview(&app, &profile_id, &tab_id, target.clone())?;
        }
        tabs::TabLifecycle::Creating => {
            return Err("This tab is still opening. Wait for it to finish, then retry.".into())
        }
        tabs::TabLifecycle::Closing => {
            return Err("This tab is closing. Select another tab or retry shortly.".into())
        }
    }
    emit_tabs_state(&app, &profile_id);
    navigation_log(
        "navigation_command_completed",
        &profile_id,
        &url_log_fields(&target),
    );
    Ok(target.to_string())
}

#[tauri::command]
fn browser_state(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<NavigationState, String> {
    require_profile_chrome(&webview, &profile_id)?;
    Ok(navigation_state(&app, &profile_id))
}

#[tauri::command]
fn browser_tabs_state(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<tabs::ProfileTabsSnapshot, String> {
    require_profile_chrome(&webview, &profile_id)?;
    app.state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .profile_tabs_snapshot(&profile_id)
}

#[tauri::command]
async fn browser_new_tab(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<String, String> {
    require_profile_chrome(&webview, &profile_id)?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let (previous_label, previous_ready) = {
        let registry = store
            .registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?;
        let profile = registry
            .profile(&profile_id)
            .ok_or_else(|| "The profile is not open.".to_owned())?;
        let previous = profile
            .tabs
            .get(&profile.active_tab_id)
            .ok_or_else(|| "The active tab is unavailable.".to_owned())?;
        (
            previous.webview_label.clone(),
            previous.lifecycle == tabs::TabLifecycle::Ready,
        )
    };
    if previous_ready {
        if let Some(previous) = app.get_webview(&previous_label) {
            previous.hide().map_err(|_| {
                "Could not hide the current tab before creating a new one.".to_owned()
            })?;
        }
    }
    let tab_result = {
        let store = app.state::<NavigationStore>();
        let mut registry = store
            .registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?;
        registry.add_tab_generated(&profile_id).and_then(|id| {
            registry.select_tab(&profile_id, &id)?;
            Ok(id)
        })
    };
    let tab_id = match tab_result {
        Ok(tab_id) => tab_id,
        Err(error) => {
            if previous_ready {
                if let Some(previous) = app.get_webview(&previous_label) {
                    let _ = previous.show();
                }
            }
            return Err(error);
        }
    };
    emit_tabs_state(&app, &profile_id);
    emit_state(
        &app,
        &profile_id,
        &navigation_state_for(&app, &profile_id, &tab_id),
    );
    Ok(tab_id)
}

#[tauri::command]
async fn browser_select_tab(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    tab_id: String,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let (old_id, old_label, old_ready, target_label, target_ready) = {
        let store = app.state::<NavigationStore>();
        let registry = store
            .registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?;
        let profile = registry
            .profile(&profile_id)
            .ok_or_else(|| "The profile is not open.".to_owned())?;
        let old = profile
            .tabs
            .get(&profile.active_tab_id)
            .ok_or_else(|| "The active tab is unavailable.".to_owned())?;
        let target = profile
            .tabs
            .get(&tab_id)
            .ok_or_else(|| "The tab does not belong to this profile.".to_owned())?;
        (
            old.id.clone(),
            old.webview_label.clone(),
            old.lifecycle == tabs::TabLifecycle::Ready,
            target.webview_label.clone(),
            target.lifecycle == tabs::TabLifecycle::Ready,
        )
    };
    if old_id == tab_id {
        return Ok(());
    }
    if old_ready {
        if let Some(old) = app.get_webview(&old_label) {
            old.hide()
                .map_err(|_| "Could not hide the previous tab.".to_owned())?;
        }
    }
    if target_ready {
        let Some(target) = app.get_webview(&target_label) else {
            if old_ready {
                if let Some(old) = app.get_webview(&old_label) {
                    let _ = old.show();
                }
            }
            return Err("The selected tab's website surface is unavailable.".into());
        };
        if let Err(error) = target.show() {
            if old_ready {
                if let Some(old) = app.get_webview(&old_label) {
                    let _ = old.show();
                }
            }
            return Err(format!("Could not show the selected tab: {error}"));
        }
        let _ = target.set_focus();
    }
    app.state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .select_tab(&profile_id, &tab_id)?;
    emit_tabs_state(&app, &profile_id);
    emit_state(
        &app,
        &profile_id,
        &navigation_state_for(&app, &profile_id, &tab_id),
    );
    Ok(())
}

#[tauri::command]
async fn browser_close_tab(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    tab_id: String,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let (
        active_id,
        is_active,
        label,
        ready,
        neighbor_id,
        neighbor_label,
        neighbor_ready,
        tab_count,
    ) = {
        let store = app.state::<NavigationStore>();
        let registry = store
            .registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?;
        let profile = registry
            .profile(&profile_id)
            .ok_or_else(|| "The profile is not open.".to_owned())?;
        let tab = profile
            .tabs
            .get(&tab_id)
            .ok_or_else(|| "The tab does not belong to this profile.".to_owned())?;
        let neighbor_id = registry.neighboring_tab(&profile_id, &tab_id)?;
        let neighbor = profile
            .tabs
            .get(&neighbor_id)
            .ok_or_else(|| "The neighboring tab is unavailable.".to_owned())?;
        (
            profile.active_tab_id.clone(),
            profile.active_tab_id == tab_id,
            tab.webview_label.clone(),
            tab.lifecycle == tabs::TabLifecycle::Ready,
            neighbor_id,
            neighbor.webview_label.clone(),
            neighbor.lifecycle == tabs::TabLifecycle::Ready,
            profile.ordered_tab_ids.len(),
        )
    };
    if is_active && ready {
        if let Some(content) = app.get_webview(&label) {
            content
                .hide()
                .map_err(|_| "Could not hide the tab being closed.".to_owned())?;
        }
    }
    if is_active && neighbor_id != tab_id && neighbor_ready {
        let Some(neighbor) = app.get_webview(&neighbor_label) else {
            if ready {
                if let Some(content) = app.get_webview(&label) {
                    let _ = content.show();
                }
            }
            return Err("The neighboring tab's website surface is unavailable.".into());
        };
        if let Err(error) = neighbor.show() {
            if ready {
                if let Some(content) = app.get_webview(&label) {
                    let _ = content.show();
                }
            }
            return Err(format!("Could not show the neighboring tab: {error}"));
        }
    }
    if let Some(content) = app.get_webview(&label) {
        if let Err(error) = content.close() {
            if is_active && neighbor_id != tab_id && neighbor_ready {
                if let Some(next) = app.get_webview(&neighbor_label) {
                    let _ = next.hide();
                }
            }
            if is_active && ready {
                if let Some(current) = app.get_webview(&label) {
                    let _ = current.show();
                }
            }
            return Err(format!("Could not close the native tab surface: {error}"));
        }
    }
    let selected = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .close_tab(&profile_id, &tab_id)?;
    if is_active && tab_count > 1 && neighbor_ready {
        if let Some(next) = app.get_webview(&neighbor_label) {
            let _ = next.set_focus();
        }
    }
    if selected == active_id || selected == tab_id {
        let state = navigation_state_for(&app, &profile_id, &selected);
        emit_state(&app, &profile_id, &state);
    } else {
        emit_state(
            &app,
            &profile_id,
            &navigation_state_for(&app, &profile_id, &selected),
        );
    }
    emit_tabs_state(&app, &profile_id);
    Ok(())
}

#[tauri::command]
async fn browser_back(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    tab_id: String,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let content_label = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .tab_label(&profile_id, &tab_id)?;
    let content = app
        .get_webview(&content_label)
        .ok_or_else(|| "No page is open to navigate back.".to_owned())?;
    let update = {
        let store = app.state::<NavigationStore>();
        let result = store
            .registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
            .navigation_mut(&profile_id, &tab_id)
            .map(|state| {
                let index = state
                    .index
                    .ok_or_else(|| "There is no previous page.".to_owned())?;
                if index == 0 {
                    return Err("There is no previous page.".to_owned());
                }
                state.index = Some(index - 1);
                state.pending_history_index = Some(index - 1);
                if let Some(url) = state.entries.get(index - 1) {
                    state.current_url = Some(url.clone());
                }
                Ok(())
            })
            .ok_or_else(|| "Navigation state is unavailable.".to_owned())?;
        result
    };
    update?;
    content
        .eval("history.back()")
        .map_err(|_| "Could not navigate back.".to_owned())?;
    emit_state(
        &app,
        &profile_id,
        &navigation_state_for(&app, &profile_id, &tab_id),
    );
    Ok(())
}

#[tauri::command]
async fn browser_forward(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    tab_id: String,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let content_label = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .tab_label(&profile_id, &tab_id)?;
    let content = app
        .get_webview(&content_label)
        .ok_or_else(|| "No page is open to navigate forward.".to_owned())?;
    let update = {
        let store = app.state::<NavigationStore>();
        let result = store
            .registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
            .navigation_mut(&profile_id, &tab_id)
            .map(|state| {
                let index = state
                    .index
                    .ok_or_else(|| "There is no next page.".to_owned())?;
                if index + 1 >= state.entries.len() {
                    return Err("There is no next page.".to_owned());
                }
                state.index = Some(index + 1);
                state.pending_history_index = Some(index + 1);
                if let Some(url) = state.entries.get(index + 1) {
                    state.current_url = Some(url.clone());
                }
                Ok(())
            })
            .ok_or_else(|| "Navigation state is unavailable.".to_owned())?;
        result
    };
    update?;
    content
        .eval("history.forward()")
        .map_err(|_| "Could not navigate forward.".to_owned())?;
    emit_state(
        &app,
        &profile_id,
        &navigation_state_for(&app, &profile_id, &tab_id),
    );
    Ok(())
}

#[tauri::command]
async fn browser_reload(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    tab_id: String,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let label = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .tab_label(&profile_id, &tab_id)?;
    app.get_webview(&label)
        .ok_or_else(|| "No page is open to reload.".to_owned())?
        .reload()
        .map_err(|_| "Could not reload the current page.".into())
}

#[tauri::command]
async fn browser_stop(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    tab_id: String,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let label = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .tab_label(&profile_id, &tab_id)?;
    app.get_webview(&label)
        .ok_or_else(|| "No page is loading.".to_owned())?
        .eval("window.stop()")
        .map_err(|_| "Could not stop the current page load.".to_owned())?;
    let generation = app
        .state::<NavigationStore>()
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?
        .tab_snapshot(&profile_id, &tab_id)?
        .generation;
    set_tab_loading(&app, &profile_id, &tab_id, generation, false);
    Ok(())
}

#[tauri::command]
async fn close_profile(app: AppHandle, webview: Webview, profile_id: String) -> Result<(), String> {
    require_local_shell(&webview, Some(&profile_id))?;
    let store = app.state::<NavigationStore>();
    let _operation = store.native_ops.lock().await;
    let (window_label, _, _) = browser_labels(&profile_id)?;
    let store = app.state::<NavigationStore>();
    store.mark_closing(&profile_id)?;
    if let Some(window) = app.get_window(&window_label) {
        if window.close().is_err() {
            store.cancel_close(&profile_id);
            return Err("Could not close the selected browser window.".to_owned());
        }
        store.reset_profile(&profile_id);
    } else {
        store.finish_close(&profile_id);
    }
    Ok(())
}

#[tauri::command]
fn profile_directory(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<String, String> {
    require_local_shell(&webview, Some(&profile_id))?;
    let (_, path) = profile_details(&app, &profile_id)?;
    Ok(path.display().to_string())
}

#[tauri::command]
fn list_profiles(
    webview: Webview,
    store: tauri::State<'_, ProfileStore>,
    current_profile_id: Option<String>,
) -> Result<Vec<BrowserProfile>, String> {
    require_local_shell(&webview, current_profile_id.as_deref())?;
    store.list()
}

#[tauri::command]
fn create_profile(
    app: AppHandle,
    webview: Webview,
    store: tauri::State<'_, ProfileStore>,
    current_profile_id: Option<String>,
    name: String,
    avatar: String,
    accent: String,
) -> Result<BrowserProfile, String> {
    require_local_shell(&webview, current_profile_id.as_deref())?;
    let profile = store.create(&name, &avatar, &accent)?;
    publish_manifest(&app);
    let _ = app.emit("browser:profiles-changed", ());
    Ok(profile)
}

#[tauri::command]
fn update_profile(
    app: AppHandle,
    webview: Webview,
    store: tauri::State<'_, ProfileStore>,
    current_profile_id: Option<String>,
    profile_id: String,
    name: String,
    avatar: String,
    accent: String,
) -> Result<BrowserProfile, String> {
    require_local_shell(&webview, current_profile_id.as_deref())?;
    let profile = store.update(&profile_id, &name, &avatar, &accent)?;
    publish_manifest(&app);
    let _ = app.emit("browser:profiles-changed", ());
    Ok(profile)
}

#[tauri::command]
fn show_profile_manager(
    app: AppHandle,
    webview: Webview,
    current_profile_id: Option<String>,
) -> Result<(), String> {
    require_local_shell(&webview, current_profile_id.as_deref())?;
    let landing = app
        .get_window("main")
        .ok_or_else(|| "The profile landing window is unavailable.".to_owned())?;
    landing
        .show()
        .map_err(|_| "Could not show profile management.".to_owned())?;
    landing
        .set_focus()
        .map_err(|_| "Could not focus profile management.".to_owned())
}

/// Rewrites `%LOCALAPPDATA%\LEVI\ecosystem\browser.json` with the current Spaces
/// so Command Center can find this executable and offer "Open in Space".
/// Asks every open claude.ai tab for a usage-limit notice (see `limits`).
fn watch_usage_limits(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(limits::POLL);
        let Ok(profiles) = app.state::<ProfileStore>().list() else {
            continue;
        };
        let Ok(local) = app.path().local_data_dir() else {
            continue;
        };
        let mut tabs = Vec::new();
        if let Ok(registry) = app.state::<NavigationStore>().registry.lock() {
            for profile in &profiles {
                let Some(open) = registry.profile(&profile.id) else {
                    continue;
                };
                for (tab_id, tab) in &open.tabs {
                    let on_claude = registry
                        .tab_snapshot(&profile.id, tab_id)
                        .ok()
                        .and_then(|snapshot| snapshot.current_url)
                        .is_some_and(|url| limits::watched(&url));
                    if on_claude && tab.lifecycle == tabs::TabLifecycle::Ready {
                        tabs.push((
                            profile.id.clone(),
                            profile.name.clone(),
                            tab.webview_label.clone(),
                        ));
                    }
                }
            }
        }
        for (space_id, space_name, label) in tabs {
            let Some(content) = app.get_webview(&label) else {
                continue;
            };
            let (handle, dir) = (app.clone(), ecosystem::manifest_dir(&local));
            let _ = content.eval_with_callback(limits::PROBE, move |answer| {
                if let Some(message) = limits::parse_answer(&answer) {
                    let signals = handle.state::<limits::LimitSignals>();
                    if let Err(error) = signals.record(&dir, &space_id, &space_name, message) {
                        log::warn!("usage-limit signal not saved: {error}");
                    }
                }
            });
        }
    });
}

fn publish_manifest(app: &AppHandle) {
    let result = (|| -> Result<PathBuf, String> {
        let local = app
            .path()
            .local_data_dir()
            .map_err(|error| format!("Could not resolve the local data folder: {error}"))?;
        let executable = std::env::current_exe()
            .map_err(|error| format!("Could not resolve the Browser executable: {error}"))?;
        let profiles = app.state::<ProfileStore>().list()?;
        ecosystem::write_manifest(
            &ecosystem::manifest_dir(&local),
            &app.package_info().version.to_string(),
            &executable,
            &profiles,
        )
    })();
    if let Err(error) = result {
        log::warn!("Could not publish the LEVI ecosystem manifest: {error}");
    }
}

/// Handles `--space <id> --open <url>` from this launch, or from a second launch
/// forwarded by single-instance. A forwarded launch without a request brings the
/// profile manager forward. Invalid requests are logged and ignored.
fn handle_launch(app: &AppHandle, argv: Vec<String>, forwarded: bool) {
    let request = match ecosystem::parse_launch_args(&argv) {
        Ok(Some(request)) => request,
        Ok(None) => {
            if forwarded {
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.show();
                    let _ = main.set_focus();
                }
            }
            return;
        }
        Err(error) => {
            log::warn!("Ignored a launch request: {error}");
            return;
        }
    };
    if app.state::<ProfileStore>().get(&request.space).is_err() {
        log::warn!(
            "Ignored a launch request for unknown Space {}",
            request.space
        );
        return;
    }
    if let Err(error) = app.state::<LaunchQueue>().push(&request) {
        log::warn!("Ignored a launch request: {error}");
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let space = request.space;
        match open_profile_window(app.clone(), space.clone()).await {
            // The chrome takes queued pages on load; an already-open chrome is nudged.
            Ok(_) => {
                if let Ok((_, chrome, _)) = browser_labels(&space) {
                    let _ = app.emit_to(
                        tauri::EventTarget::webview(chrome),
                        "browser:open-request",
                        serde_json::json!({ "profileId": space }),
                    );
                }
            }
            Err(error) => log::warn!("Could not open Space {space} for a launch request: {error}"),
        }
    });
}

/// Hands a Space's chrome the pages queued for it by launch requests, once.
#[tauri::command]
fn browser_take_launch_urls(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<Vec<String>, String> {
    require_profile_chrome(&webview, &profile_id)?;
    Ok(app.state::<LaunchQueue>().take(&profile_id))
}

fn main() {
    tauri::Builder::default()
        // Registered first: a second launch hands its arguments to this instance
        // instead of starting another Browser on the same WebView2 folders.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            handle_launch(app, argv, true);
        }))
        .plugin(log_plugin())
        .manage(NavigationStore::default())
        .manage(LaunchQueue::default())
        .setup(|app| {
            let catalog = app
                .path()
                .app_local_data_dir()?
                .join("profile-catalog.jsonl");
            let store = ProfileStore::load(catalog)
                .map_err(|error| std::io::Error::new(std::io::ErrorKind::Other, error))?;
            app.manage(store);
            app.manage(LibraryStore::new(
                app.path().app_local_data_dir()?.join("library"),
            ));
            app.manage(limits::LimitSignals::default());
            watch_usage_limits(app.handle().clone());
            publish_manifest(app.handle());
            handle_launch(app.handle(), std::env::args().collect(), false);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_profiles,
            create_profile,
            update_profile,
            show_profile_manager,
            open_profile,
            close_profile,
            profile_directory,
            browser_navigate,
            browser_state,
            browser_tabs_state,
            browser_new_tab,
            browser_select_tab,
            browser_close_tab,
            browser_back,
            browser_forward,
            browser_reload,
            browser_stop,
            browser_take_launch_urls,
            browser_history,
            browser_clear_history,
            browser_bookmarks,
            browser_toggle_bookmark,
            browser_is_bookmarked,
            browser_last_session,
            browser_set_overlay,
            browser_all_tabs,
            browser_focus_tab
        ])
        .run(tauri::generate_context!())
        .expect("LEVI Browser failed to start");
}

/* ---------- Library: history, bookmarks, last session ---------- */

#[tauri::command]
fn browser_history(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    query: Option<String>,
) -> Result<Vec<library::HistoryEntry>, String> {
    require_profile_chrome(&webview, &profile_id)?;
    app.state::<LibraryStore>()
        .history(&profile_id, query.as_deref().unwrap_or(""), 300)
}

#[tauri::command]
fn browser_clear_history(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    app.state::<LibraryStore>().clear_history(&profile_id)
}

#[tauri::command]
fn browser_bookmarks(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<Vec<library::Bookmark>, String> {
    require_profile_chrome(&webview, &profile_id)?;
    app.state::<LibraryStore>().bookmarks(&profile_id)
}

#[tauri::command]
fn browser_toggle_bookmark(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    url: String,
    title: String,
) -> Result<bool, String> {
    require_profile_chrome(&webview, &profile_id)?;
    app.state::<LibraryStore>()
        .toggle_bookmark(&profile_id, &url, &title)
}

#[tauri::command]
fn browser_is_bookmarked(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    url: String,
) -> Result<bool, String> {
    require_profile_chrome(&webview, &profile_id)?;
    app.state::<LibraryStore>().is_bookmarked(&profile_id, &url)
}

#[tauri::command]
fn browser_last_session(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<Vec<String>, String> {
    require_profile_chrome(&webview, &profile_id)?;
    app.state::<LibraryStore>().session(&profile_id)
}

/// Hides the active page while a full-height panel (Library, tab search, Space menu) is open
/// in the toolbar, and shows it again afterwards. Pages are native views drawn above the toolbar.
#[tauri::command]
fn browser_set_overlay(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    open: bool,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    let label = {
        let store = app.state::<NavigationStore>();
        let registry = store
            .registry
            .lock()
            .map_err(|_| "Browser tab registry is unavailable.".to_owned())?;
        registry.profile(&profile_id).and_then(|profile| {
            profile
                .tabs
                .get(&profile.active_tab_id)
                .filter(|tab| tab.lifecycle == tabs::TabLifecycle::Ready)
                .map(|tab| tab.webview_label.clone())
        })
    };
    if let Some(content) = label.and_then(|label| app.get_webview(&label)) {
        if open { content.hide() } else { content.show() }
            .map_err(|_| "Could not change the page view.".to_owned())?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenTab {
    profile_id: String,
    profile_name: String,
    accent: String,
    tab_id: String,
    title: String,
    url: String,
    active: bool,
}

/// Every open tab in every open Space, for tab search.
#[tauri::command]
fn browser_all_tabs(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
) -> Result<Vec<OpenTab>, String> {
    require_profile_chrome(&webview, &profile_id)?;
    let profiles = app.state::<ProfileStore>().list()?;
    let store = app.state::<NavigationStore>();
    let registry = store
        .registry
        .lock()
        .map_err(|_| "Browser tab registry is unavailable.".to_owned())?;
    let mut found = Vec::new();
    for profile in profiles {
        if let Ok(snapshot) = registry.profile_tabs_snapshot(&profile.id) {
            for tab in snapshot.tabs {
                found.push(OpenTab {
                    profile_id: profile.id.clone(),
                    profile_name: profile.name.clone(),
                    accent: profile.accent.clone(),
                    active: tab.id == snapshot.active_tab_id,
                    title: tab.title.clone().unwrap_or_default(),
                    url: tab.current_url.clone().unwrap_or_default(),
                    tab_id: tab.id,
                });
            }
        }
    }
    Ok(found)
}

/// Brings another Space's window forward and asks its toolbar to select the tab;
/// each Space still selects its own tabs through its own guarded command.
#[tauri::command]
fn browser_focus_tab(
    app: AppHandle,
    webview: Webview,
    profile_id: String,
    target_profile_id: String,
    tab_id: String,
) -> Result<(), String> {
    require_profile_chrome(&webview, &profile_id)?;
    let (window_label, chrome_label, _) = browser_labels(&target_profile_id)?;
    if let Some(window) = app.get_window(&window_label) {
        let _ = window.unminimize();
        window
            .set_focus()
            .map_err(|_| "Could not bring that Space forward.".to_owned())?;
    }
    app.emit_to(
        tauri::EventTarget::webview(chrome_label),
        "browser:select-tab",
        tab_id,
    )
    .map_err(|_| "Could not reach that Space.".to_owned())
}

#[cfg(test)]
mod tests {
    use super::{
        browser_labels, content_bounds, resolve_address, NavigationState, NavigationStore,
        CHROME_HEIGHT, FRAME,
    };

    #[test]
    fn pages_sit_below_the_toolbar_and_inside_the_frame() {
        assert_eq!(
            content_bounds(1120.0, 760.0, false),
            (FRAME, CHROME_HEIGHT, 1112.0, 654.0)
        );
        assert_eq!(
            content_bounds(1120.0, 760.0, true),
            (0.0, CHROME_HEIGHT, 1120.0, 658.0)
        );
        assert_eq!(content_bounds(50.0, 50.0, false).2, 100.0);
    }

    #[test]
    fn chrome_capability_covers_created_profiles_but_never_website_content() {
        let capability: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/browser-chrome.json")).unwrap();
        let patterns: Vec<&str> = capability["webviews"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|pattern| pattern.as_str())
            .collect();
        // Only exact labels and trailing-* globs are expected in this file.
        let matches = |label: &str| {
            patterns
                .iter()
                .any(|pattern| match pattern.strip_suffix('*') {
                    Some(prefix) => label.starts_with(prefix),
                    None => label == *pattern,
                })
        };
        for profile in ["alpha", "beta", "p-18f2a9c-1"] {
            let (window, chrome, content) = browser_labels(profile).unwrap();
            assert!(matches(&chrome), "{chrome} must receive browser events");
            assert!(!matches(&window));
            assert!(!matches(&content));
            assert!(!matches(&format!("content-{profile}-tab-3")));
        }
        assert!(!matches("main"));
    }

    #[test]
    fn accepts_https_http_and_scheme_less_domains() {
        assert_eq!(
            resolve_address("https://example.com", "https://duckduckgo.com/?q={query}")
                .unwrap()
                .as_str(),
            "https://example.com/"
        );
        assert_eq!(
            resolve_address("http://example.com", "https://duckduckgo.com/?q={query}")
                .unwrap()
                .scheme(),
            "http"
        );
        assert_eq!(
            resolve_address("example.com", "https://duckduckgo.com/?q={query}")
                .unwrap()
                .as_str(),
            "https://example.com/"
        );
    }

    #[test]
    fn sends_plain_queries_to_configured_https_search() {
        let result =
            resolve_address("hello world", "https://www.google.com/search?q={query}").unwrap();
        assert_eq!(result.host_str(), Some("www.google.com"));
        assert_eq!(result.query(), Some("q=hello+world"));
        let single_word = resolve_address("weather", "https://duckduckgo.com/?q={query}").unwrap();
        assert_eq!(single_word.query(), Some("q=weather"));
    }

    #[test]
    fn rejects_unsupported_or_invalid_schemes_and_search_templates() {
        assert!(
            resolve_address("javascript:alert(1)", "https://duckduckgo.com/?q={query}").is_err()
        );
        assert!(
            resolve_address("file:///C:/secret.txt", "https://duckduckgo.com/?q={query}").is_err()
        );
        assert!(resolve_address("not a valid search", "javascript:{query}").is_err());
    }

    #[test]
    fn closing_and_reopening_alpha_clears_only_alpha_navigation_state() {
        let store = NavigationStore::default();
        store.ensure_profile("alpha").unwrap();
        store.ensure_profile("beta").unwrap();
        store.with_active_navigation("alpha", |state| {
            state.current_url = Some("https://old-alpha.example/".into());
            state.entries.push("https://old-alpha.example/".into());
            state.index = Some(0);
        });
        store.with_active_navigation("beta", |state| {
            state.current_url = Some("https://beta.example/".into());
            state.entries.push("https://beta.example/".into());
            state.index = Some(0);
        });

        store.mark_closing("alpha").unwrap();
        assert!(store.is_closing("alpha").unwrap());
        assert!(!store.is_closing("beta").unwrap());
        store.finish_close("alpha");

        assert_eq!(store.state_or_default("alpha"), NavigationState::default());
        assert_eq!(
            store.state_or_default("beta").current_url.as_deref(),
            Some("https://beta.example/")
        );

        assert!(!store.is_closing("alpha").unwrap());
        store.ensure_profile("alpha").unwrap();
        store.with_active_navigation("alpha", |state| {
            state.current_url = Some("https://new-alpha.example/".into());
            state.entries.push("https://new-alpha.example/".into());
            state.index = Some(0);
        });
        assert_eq!(
            store.state_or_default("alpha").current_url.as_deref(),
            Some("https://new-alpha.example/")
        );
        assert_eq!(
            store.state_or_default("beta").current_url.as_deref(),
            Some("https://beta.example/")
        );
    }

    #[test]
    fn closing_and_reopening_beta_clears_only_beta_navigation_state() {
        let store = NavigationStore::default();
        store.ensure_profile("alpha").unwrap();
        store.ensure_profile("beta").unwrap();
        store.with_active_navigation("alpha", |state| {
            state.current_url = Some("https://alpha.example/".into());
            state.entries.push("https://alpha.example/".into());
            state.index = Some(0);
        });
        store.with_active_navigation("beta", |state| {
            state.current_url = Some("https://old-beta.example/".into());
            state.entries.push("https://old-beta.example/".into());
            state.index = Some(0);
        });

        store.mark_closing("beta").unwrap();
        store.finish_close("beta");
        assert_eq!(store.state_or_default("beta"), NavigationState::default());
        assert_eq!(
            store.state_or_default("alpha").current_url.as_deref(),
            Some("https://alpha.example/")
        );

        assert!(!store.is_closing("beta").unwrap());
        store.ensure_profile("beta").unwrap();
        store.with_active_navigation("beta", |state| {
            state.current_url = Some("https://new-beta.example/".into());
            state.entries.push("https://new-beta.example/".into());
            state.index = Some(0);
        });
        assert_eq!(
            store.state_or_default("beta").current_url.as_deref(),
            Some("https://new-beta.example/")
        );
        assert_eq!(
            store.state_or_default("alpha").current_url.as_deref(),
            Some("https://alpha.example/")
        );
    }
}
