import { Html, Head, Main, NextScript } from "next/document";

/**
 * There is no theme-switching script here, and that is deliberate.
 *
 * The template this started from read `localStorage.theme` before hydration and toggled a
 * `dark` class on `<html>`. That machinery exists to serve a choice we no longer offer, and
 * leaving it would be worse than useless: a stale `localStorage.theme = "light"` from an
 * earlier visit would still strip the class, half-rendering the site against light-theme
 * styles that no longer exist.
 *
 * The theme is the reader's system setting, light or dark, and it is expressed once: the
 * colour variables in `globals.css` change under `prefers-color-scheme`. `color-scheme` is the
 * part CSS variables cannot do: it tells the browser to render scrollbars, form controls and
 * the canvas before first paint in the matching scheme, which is what removes the flash of the
 * other theme on first load.
 */
export default function Document() {
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="light dark" />
        <meta name="theme-color" content="#f5f7f9" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0d1117" media="(prefers-color-scheme: dark)" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
