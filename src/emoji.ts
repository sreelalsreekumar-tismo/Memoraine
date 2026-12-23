/** Short names for :name: typing. */
export const EMOJI: Record<string, string> = {
  smile: '😄', grin: '😁', joy: '😂', laugh: '😆', wink: '😉', blush: '😊', heart_eyes: '😍', star_struck: '🤩', thinking: '🤔', cool: '😎', party: '🥳', sleepy: '😴', mindblown: '🤯', cry: '😢', sob: '😭', angry: '😠', scream: '😱', sweat: '😅', relieved: '😌', neutral: '😐',
  thumbsup: '👍', thumbsdown: '👎', clap: '👏', pray: '🙏', wave: '👋', ok: '👌', muscle: '💪', raised_hands: '🙌', handshake: '🤝', eyes: '👀', point_right: '👉', point_up: '☝️',
  heart: '❤️', blue_heart: '💙', green_heart: '💚', yellow_heart: '💛', fire: '🔥', sparkles: '✨', star: '⭐', rocket: '🚀', tada: '🎉', trophy: '🏆', bulb: '💡', zap: '⚡', boom: '💥', hundred: '💯', check: '✅', x: '❌', warning: '⚠️', question: '❓', exclamation: '❗',
  memo: '📝', book: '📖', books: '📚', pin: '📌', paperclip: '📎', calendar: '📅', clock: '⏰', hourglass: '⏳', bell: '🔔', mail: '📧', phone: '📞', computer: '💻', bug: '🐞', wrench: '🔧', gear: '⚙️', lock: '🔒', key: '🔑', link: '🔗', chart: '📈', money: '💰', house: '🏠', office: '🏢',
  sun: '☀️', moon: '🌙', cloud: '☁️', rain: '🌧️', snow: '❄️', tree: '🌳', flower: '🌸', coffee: '☕', pizza: '🍕', cake: '🎂', apple: '🍎', music: '🎵', art: '🎨', camera: '📷', gift: '🎁', flag: '🚩', target: '🎯', puzzle: '🧩', brain: '🧠', robot: '🤖',
};
export const emojiFor = (name: string): string | undefined => EMOJI[name.toLowerCase()];
