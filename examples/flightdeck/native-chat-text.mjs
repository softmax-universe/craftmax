// Rust char::is_control, with the guest's exception for LF.
export const unsupportedChatControl = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u;

export function validNativeChat(text) {
  return typeof text === 'string' && text.isWellFormed() && /\P{White_Space}/u.test(text) &&
    Buffer.byteLength(text) <= 4096 && !unsupportedChatControl.test(text);
}
