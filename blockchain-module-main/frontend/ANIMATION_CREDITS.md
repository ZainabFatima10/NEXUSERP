# Animation credits

All Lottie animations are loaded from local files in `src/assets/lottie/` — nothing is hotlinked.
`src/components/Lottie.tsx` picks a file up automatically by name (`<name>.lottie` preferred, `<name>.json` also works).
Until a file is present, that placement shows the built-in themed illustration instead.

## Status: files still to be added

LottieFiles blocks automated downloads, so none of the files below are in the repo yet.
For each row: open the link, confirm the page says **"Free to use under the Lottie Simple License"**,
download the **dotLottie** file, and save it under the exact file name shown.

Licence check key: **Seen** = the licence line appeared in search results for that page.
**Confirm** = listed as free, but the licence line still needs checking on the page before use.

| Save as (`src/assets/lottie/`) | Used on | Animation | Author | Source | Licence |
|---|---|---|---|---|---|
| `login-security.lottie` | Login | Secure Login Icon | Nadeem Javed | https://lottiefiles.com/free-animation/secure-login-icon-lottie-animation-Mx8IQdwU48 | Confirm |
| `signup-customer.lottie` | Signup | Smart City | Aexr Graphics | https://lottiefiles.com/free-animation/smart-city-tQmBfwcRND | Seen |
| `hero-grid.lottie` | Marketing hero | grid | Shashank Shekhar | https://lottiefiles.com/90985-grid | Seen |
| `module-analytics.lottie` | Marketing: Demand Prediction card | Data Dashboard | cagatay celebioglu | https://lottiefiles.com/free-animation/data-dashboard-FgLjuR4Zmq | Seen |
| `module-handshake.lottie` | Marketing: Inventory Management card | Business Partnership / Contract / Handshake | Mahendra Bhunwal | https://lottiefiles.com/73195-business-partnership-contract-handshake | Confirm |
| `module-voice.lottie` | Marketing: User Complaints (VEMA) card; Customer Portal empty state | Voice Assistant Mic States | Cya Design | https://lottiefiles.com/free-animation/voice-assistant-mic-states-17PDQbktS1 | Confirm |
| `vendor-handshake.lottie` | Vendor form header | Business Partners Handshaking / Collaboration | Mahendra Bhunwal | https://lottiefiles.com/free-animation/business-partners-handshaking-collaboration-XL1mfBr2Og | Confirm |
| `success.lottie` | Vendor form success state | Check mark – Success | Victor Winnhed | https://lottiefiles.com/free-animation/check-mark-success-animation-mXuKRByCaH | Seen |
| `loading.lottie` | Page loading | Loader | LottieFiles | https://lottiefiles.com/free-animation/loader-yCJNGhsGuz | Confirm |
| `empty.lottie` | Empty states | Empty Box | Animo Arts | https://lottiefiles.com/free-animation/empty-box-uNf2uP0OdP | Confirm |
| `voice-wave.lottie` | Complaint voice recording (listening state) | Sound wave | LottieFiles | https://lottiefiles.com/free-animation/sound-wave-chsIkS7TDp | Confirm |
| `not-found.lottie` | 404 | 404 Page not found | Any Motions | https://lottiefiles.com/free-animation/404-page-not-found-4uu9KfiZWS | Seen |

Reserved names with no placement wired yet: `delivery` (order tracking —
[Delivery truck by Uvais](https://lottiefiles.com/free-animation/delivery-truck-yOHs0zvOJK), Seen) and `error`
([Error Warning Alert by Milad Ghiravani](https://lottiefiles.com/free-animation/error-warning-alert-gcRNKYaZus), Seen).

Once a file is saved, update its row here with the download date.

## Recolouring

The files have not been recoloured, because they are not in the repo yet. After downloading, recolour each one to the
palette in `src/index.css` (primary `#1D6FD8` / `#4C9AFF`, accent `#38BDF8` / `#22D3EE`) — the LottieFiles page has a
colour-palette editor before download. A file that must differ between themes needs a dotLottie with two themes, or two files.

## Rules the player follows

- Lazy-loaded: the player code and each file are fetched only when the animation scrolls into view.
- Paused while off screen.
- `prefers-reduced-motion`: the animation is shown on its first frame and does not play.
- Decorative only (`aria-hidden`, no pointer events); never placed behind a form or data table.
