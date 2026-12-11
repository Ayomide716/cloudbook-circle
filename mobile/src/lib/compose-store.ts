/** Photos picked before the composer opens (the photo button opens the picker first). */
export type PickedPhoto = { uri: string; width: number; height: number };
let pending: PickedPhoto[] = [];
export const setPendingPhotos = (p: PickedPhoto[]) => {
  pending = p;
};
export const takePendingPhotos = () => {
  const p = pending;
  pending = [];
  return p;
};
