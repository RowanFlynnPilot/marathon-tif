# marathon-tif

The TIF Scorecard — is tax increment financing in Marathon County paying
off? District-by-district performance built from Wisconsin Department of
Revenue public data, for Wausau Pilot & Review.

**Live:** https://rowanflynnpilot.github.io/marathon-tif/

## Data sources

- **TID value certifications** (statewide Excel, one file per year, 2019+):
  `https://www.revenue.wi.gov/SLFReportstif/{year}tifcomun.xlsx`
- **PE-300 TID Annual Reports** (DOR Vault public REST API, 2018+):
  `https://ww2.revenue.wi.gov/VaultPublic/rest/tidar/comun/comuninformationget/{year}`
  for the index, then
  `https://ww2.revenue.wi.gov/VaultPublic/rest/core/submission?subId=TIDAR-{year}-{auth}-{tidnum}-{tidacct}&system=tidar`
  per filing.

- **Tax Increment Worksheets** (Form PC-202, one PDF per levy year, 2023+):
  `https://www.revenue.wi.gov/SLFReportscotvc/TIW-{year}.pdf`, with
  `{year}tifsch.xlsx` and `{year}tifspl.xlsx` beside the certifications for
  each TID's school and special district split (`jurisdictions.py`).

`fetch_tif_data.py` distills all three into one file per county,
`public/data/counties/<county>.json`, and `public/data/index.json`, which lists
every county with its totals. Filings already fetched are kept in
`data/filings/` and not requested again. Data refreshes weekly via GitHub
Actions; a data commit redeploys the site.

## Embedding

The widget posts its rendered height to the host page whenever it changes
(load, drilldown expand/collapse), so the iframe can resize instead of
clipping or leaving dead space. When a deep link or the opening chart calls up a
district, the message also carries that row's distance from the top of the frame,
because only the host page can scroll to it. Payload: `{ source: "marathon-tif",
height: <number>, top?: <number> }`.

The snippet also forwards a `?district=<id>` query param from the article URL
into the iframe, so deep links (see below) work inside a story, not just on
the standalone page. Such a frame loads at once: a lazy one would wait for the
reader to scroll near it.

```html
<iframe id="marathon-tif" src="https://rowanflynnpilot.github.io/marathon-tif/"
        style="width: 100%; height: 1400px; border: 0;" title="The TIF Scorecard"
        allow="clipboard-write" loading="lazy"></iframe>
<script>
  (function () {
    var frame = document.getElementById("marathon-tif");
    var district = new URLSearchParams(window.location.search).get("district");
    if (district) {
      var url = new URL(frame.src);
      url.searchParams.set("district", district);
      frame.loading = "eager";
      frame.src = url;
    }
    window.addEventListener("message", function (event) {
      if (event.origin !== "https://rowanflynnpilot.github.io") return;
      if (!event.data || event.data.source !== "marathon-tif") return;
      frame.style.height = event.data.height + "px";
      if (event.data.top !== undefined) {
        window.scrollBy(0, frame.getBoundingClientRect().top + event.data.top - 12);
      }
    });
  })();
</script>
```

`embed-test.html` in the repo root exercises this against a local dev server
(`npm run dev`, then open `http://localhost:5173/marathon-tif/embed-test.html`).

## Choosing a county

With no query string the widget shows Marathon County. `?county=<name>` (e.g.
`?county=st-croix`) shows another, and `?county=statewide` ranks all of them. A
district outside Marathon needs both: `?county=dane&district=<id>`.

## Development

```
npm install
npm run dev     # local dev server
npm run build   # production build to dist/
```

Deep links: `?district=<id>` (e.g. `?district=37291-003`) opens that
district's drilldown on load and scrolls to it. Unknown ids are ignored.
