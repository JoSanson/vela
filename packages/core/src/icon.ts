/**
 * A tab or folder icon is an emoji or, chosen from a file, a small PNG kept inline. Only this exact
 * shape is drawn as an image: anything else in the field stays text.
 */
const IMAGE_ICON = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;

/** A 64 px PNG is a few kilobytes; this leaves room and keeps the state small. */
export const MAX_IMAGE_ICON_LENGTH = 96 * 1024;

export function isImageIcon(icon: string | null | undefined): icon is string {
  return typeof icon === 'string' && icon.length <= MAX_IMAGE_ICON_LENGTH && IMAGE_ICON.test(icon);
}
