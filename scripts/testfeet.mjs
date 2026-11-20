// Synthetic test feet with ground truth (used for samples, tests and scan validation).
import { defaultParams, footFromParams } from '../src/core/foot.js';
export const EU41 = {
  L: { ...defaultParams(259, 'L'), ballWidth: 98.5, heelWidth: 65, archHeight: 12, instepHeight: 65, toeBoxHeight: 26.5 },
  R: { ...defaultParams(262, 'R'), ballWidth: 100.5, heelWidth: 66.5, archHeight: 13.5, instepHeight: 66.5, toeBoxHeight: 27 },
};
export const VARIANTS = {
  eu41R: EU41.R,
  wide: { ...defaultParams(255, 'R'), ballWidth: 108, heelWidth: 70, toeShape: 'roman' },
  narrow: { ...defaultParams(268, 'L'), ballWidth: 92, heelWidth: 61, toeShape: 'greek' },
  highArch: { ...defaultParams(248, 'R'), archHeight: 22, instepHeight: 71, toeShape: 'greek' },
  flat: { ...defaultParams(275, 'L'), archHeight: 3.5, instepHeight: 62, ballWidth: 106 },
  small: { ...defaultParams(228, 'R'), ballWidth: 88, heelWidth: 58, archHeight: 11 },
  large: { ...defaultParams(298, 'L'), ballWidth: 112, heelWidth: 75, archHeight: 15, instepHeight: 76 },
};
export const foot = (p) => footFromParams(p);
