# Google Routes preview (development only)

A staging-only adapter validates two endpoints and up to two intermediate
waypoints and requests one driving route. Only coordinates and the required
routing settings are sent. It does not accept a user-provided provider URL,
log provider errors, persist the response, or silently fall back to another
provider. It refuses responses with invalid geometry, missing metrics,
fallback metadata, or route endpoints too far from the requested points.
The result is explicitly preview-only and the existing priceable-route guard
rejects it.

No HTTP handler calls this adapter. No provider credentials or billing were
enabled, and no live Google request was made. Tests mock only the provider I/O:
`node --test apps/hub/tests/google-route-preview.test.mjs`.

To continue, review data handling and attribution before wiring the adapter
to a protected preview on the Google map. A separate staging-only Routes
credential and explicit activation flag are required. Do not reuse production
credentials or enable a paid project without approval. Do not route the
preview response into the existing quote/booking persistence paths without
a compliant design and a separate review. An eventual physical-field test
must validate the UI, location permissions and approved route provider.

Official references:
- [Compute Routes REST API](https://developers.google.com/maps/documentation/routes/reference/rest/v2/TopLevel/computeRoutes)
- [Routes policies and attributions](https://developers.google.com/maps/documentation/routes/policies)
- [API keys and prototype eligibility](https://developers.google.com/maps/documentation/routes/get-api-key)
