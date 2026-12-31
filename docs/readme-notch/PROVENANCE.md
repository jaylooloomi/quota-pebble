# README screenshots of the top notch

`scripts/readme-notch-screenshots.cjs` takes these ten pictures from the built Windows app in isolated `--demo --test-mode` storage, in Traditional Chinese and English. Run `npm run build` first.

All readings, account names and weather are synthetic. The script puts them in place of the state that the app sends to its window. No account service is contacted, and the pictures do not show a real sign-in. In the "add account" picture the account cards are hidden so that the form fits.

`hero-en.jpg` and `hero-zh-TW.jpg`, at the top of the READMEs, are put together by `npx electron scripts/readme-hero.cjs`. The two notches in them are sharp captures from the same script and the same synthetic data (`hero/compact-*.png`, `hero/quota-*.png`). The scene behind them, `hero/background.jpg`, is an illustration made with an image generator from the project's earlier overview picture.
