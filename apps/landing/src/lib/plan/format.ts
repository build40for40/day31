/** Small formatters shared by the plan view and the fit controls. */

export const formatGBP = (n: number): string => (n === 0 ? 'Free' : `£${n.toFixed(2).replace(/\.00$/, '')}`);

export const formatMinutes = (n: number): string => `${n} ${n === 1 ? 'minute' : 'minutes'}`;
