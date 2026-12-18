// Exact stylesheet fingerprints from the installed ChatGPT desktop annotation runtime.
// These permit its picker styles, not arbitrary inline CSS or script execution.
// Verified 2026-12-15, including the 2026-11-30 client; re-verify after desktop app updates.
export const ANNOTATION_STYLE_HASHES=Object.freeze([
  // Desktop comment overlay including the element metadata tooltip.
  "sha256-ZzewhgBFITQeUHvM5w6+OEK1cxiNvPd1ERZK8Kga1C8=",
  "sha256-62lPaUtpvg47KrxPOXYc0Ki8fkE6PNsbY5I9DpyEwZ4=",
  "sha256-VTQ9nmHFIYdoHDDTvnPYWon4m8WVmaYfcB3t9WSlflk=",
  "sha256-OUoShR0c3lqWNHEaHdorwfYnp/0EJHI/7QhTEUtan9w=",
  "sha256-6ddE/BE/E7OfXOyznfBSKxo7Dfm3OMuxy0O5a2y6TqI="
]);
export const PAGE_CSP="default-src 'self'; script-src 'self'; style-src 'self' "+ANNOTATION_STYLE_HASHES.map(hash=>"'"+hash+"'").join(' ')+"; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
