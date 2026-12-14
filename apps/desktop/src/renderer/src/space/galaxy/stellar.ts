const stars = ["blue", "ivory", "copper", "cloud", "silver", "peach", "white", "sand"];

// Slot 3 belongs to the personal cloud. Later turns through the palette use white there.
export const projectStarIndex = (position: number) => (position >= 3 ? position + 1 : position);
export const starTone = (index: number) =>
  stars[index !== 3 && index % 8 === 3 ? 6 : index % 8] ?? "white";
