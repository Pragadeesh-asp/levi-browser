import {
  siClaude, siDeepseek, siDiscord, siFacebook, siFigma, siGithub, siGmail,
  siGoogle, siGooglegemini, siInstagram, siMistralai, siNetflix, siPerplexity,
  siReddit, siWhatsapp, siX, siYoutube
} from 'simple-icons'

// Built in for common bookmarks saved before LEVI kept site icons. Opening
// the bookmarks bar must never send a list of sites to an icon service.
const icons: Record<string, {path:string;hex:string}> = {
  'google.com':siGoogle, 'github.com':siGithub, 'mail.google.com':siGmail,
  'gemini.google.com':siGooglegemini, 'claude.ai':siClaude, 'chat.deepseek.com':siDeepseek,
  'perplexity.ai':siPerplexity, 'chat.mistral.ai':siMistralai, 'youtube.com':siYoutube,
  'netflix.com':siNetflix, 'instagram.com':siInstagram, 'facebook.com':siFacebook,
  'reddit.com':siReddit, 'web.whatsapp.com':siWhatsapp, 'x.com':siX, 'discord.com':siDiscord,
  'figma.com':siFigma
}
export function bookmarkIcon(url:string, favicon?:string) {
  if (favicon && favicon.length<200000 && /^data:image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|webp|gif|svg\+xml);base64,/i.test(favicon)) return favicon
  try {
    const host=new URL(url).hostname.replace(/^www\./,'')
    const glyph=Object.hasOwn(icons,host)?icons[host]:null
    if (!glyph) return null
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#'+glyph.hex+'" d="'+glyph.path+'"/></svg>'
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  } catch { return null }
}
