export const ASPECTS = [
  ['Free', null],
  ['1:1', 1],
  ['3:4', 3 / 4, '4:3'],
  ['2:3', 2 / 3, '3:2'],
  ['9:16', 9 / 16, '16:9'],
];

export function canFlip(aspect) {
  return aspect > 0 && aspect !== 1;
}

export function flipAspect(aspect) {
  return canFlip(aspect) ? 1 / aspect : aspect;
}

export function aspectChipState([label, value, flippedLabel], aspect) {
  if (flippedLabel && aspect === flipAspect(value)) return { label: flippedLabel, pressed: true };
  return { label, pressed: aspect === value };
}
