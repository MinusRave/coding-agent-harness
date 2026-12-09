// Pure decision: no I/O. Credits are integers in the smallest unit.
export type Credits = number & { readonly __unit: "credits" };

export function priceInCredits(costCents: number, creditValueCents: number, margin: number): Credits {
  return Math.ceil(costCents / (creditValueCents * (1 - margin))) as Credits;
}
