/** Feature flags. Unset or any value other than "1" keeps current production behaviour. */

export function isHandoffEnabled(): boolean {
  return process.env.HANDOFF_ENABLED === "1";
}

export function isDemoOfferEnabled(): boolean {
  return process.env.DEMO_OFFER_ENABLED === "1";
}
