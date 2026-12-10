// Map provider failures to bounded diagnostic categories; never log raw responses.
export function classifyEmailError(status,detail) {
  const d=String(detail).toLowerCase();
  if(status===429 || /rate limit|too many requests/.test(d)) return "rate_limit";
  if(/non.browser|server.side|client.side|origin|api access|api calls.*disabled|hybrid/.test(d)) return "api_access";
  if(/private key|public key|access.?token|user.id|invalid key/.test(d)) return "credential";
  if(/template/.test(d)) return "template";
  if(/service|smtp|oauth/.test(d)) return "service";
  if(/recipient|address/.test(d)) return "recipient";
  if(status===401 || status===403) return "authorization";
  return "provider_error";
}
