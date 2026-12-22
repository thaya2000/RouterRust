# RouterRust

A glassy desktop app for a ZTE-style ("goform") 4G router, built with Tauri (Rust + React).

    npm install
    npm run mock     # fake router on 127.0.0.1:8088, sign in as admin / admin-test
    npm run app      # development app (only debug builds may connect to 127.0.0.1)
    npm test         # Rust tests against the fake router
    npm run dist     # Windows installer

The router password is never saved. Factory reset and firmware upgrade are deliberately absent.

Router handling is ported from RouterDeck (MIT, (c) Pramitha Jayasooriya):
https://github.com/PramithaMJ/RouterDeck
