// Shoe size conversions. EU (Paris point = 2/3 cm) and UK/US (barleycorn = 1/3 inch) are defined on LAST length;
// we use the common convention last length = foot length + 15 mm for size labels (actual toe room is set per shoe).
const PARIS = 20 / 3, BC = 25.4 / 3;
export const footToEU = (mm) => (mm + 15) / PARIS;
export const euToFoot = (eu) => eu * PARIS - 15;
export const footToUK = (mm) => (mm + 15) / BC - 25;
export const footToUSMen = (mm) => footToUK(mm) + 1;
export const footToUSWomen = (mm) => footToUK(mm) + 2;
export const roundHalf = (v) => Math.round(v * 2) / 2;
export function sizeLabels(mm) { return { mm: Math.round(mm), eu: roundHalf(footToEU(mm)), uk: roundHalf(footToUK(mm)), usM: roundHalf(footToUSMen(mm)), usW: roundHalf(footToUSWomen(mm)) }; }
