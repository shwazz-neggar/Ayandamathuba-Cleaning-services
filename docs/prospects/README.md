# B2B software companies with $10M+ raised and no homepage video

Prospect lists for video work, built on 11 December 2026.

| File | What it holds |
|---|---|
| `b2b-software-no-homepage-video-top100.csv` | 100 companies, most recently funded first |
| `b2b-software-no-homepage-video-extra.csv` | 37 more that passed every check but had older funding news |

## Columns

- **Funding round (from headline)**: the amount and round named in the news headline in **Funding headline**. Every company has a round of at least $10M, or the local-currency equivalent.
- **Publisher**, **Article date** and **Source link**: where the headline came from. The article date can be later than the round itself. The source link is a Google News link that opens the article.
- **Homepage video**: "None found" for every row. **Homepage checked (UTC)** is the day the page was checked.
- **LinkedIn page**: the company's LinkedIn link from its own website footer. Where the site has none, it's a LinkedIn company search for the name.
- **LinkedIn video**: not checked. See below.

## How the homepage was checked

We screened 561 B2B software companies. A company was dropped at the first sign of video:

1. **Raw HTML.** The homepage HTML was searched for `<video>` tags, video files (.mp4, .webm, .m3u8, .mov), and YouTube, Vimeo, Wistia, Vidyard, Loom or Mux embeds or links. This catches videos that only open when a button is clicked.
2. **Real browser.** Sites that passed step 1 were loaded in Chromium and scrolled top to bottom to trigger lazy loading. A site was dropped if any of these appeared:
   - a video element;
   - a video request on the network;
   - an embedded player;
   - a link to a video;
   - a "Watch video" or "Watch demo" style button.
3. **Hand review** of anything borderline. For example, a homepage with a play/timeline demo player was dropped.

Out of the 561 companies:

| Result | Companies |
|---|---|
| Had video | 331 |
| Probably had video (dropped to stay strict) | 30 |
| Couldn't be checked (bot wall) | 22 |
| No video | 178 |

Of the 178 with no video, 137 had a confirmed $10M+ round and are still independent.

**Limits.** A video that only loads after a click and leaves no trace in the page's HTML could still be missed. Homepages also change. Re-check a company's site just before reaching out.

## LinkedIn was not checked

LinkedIn shows a company's posts only to signed-in members and blocks automated visits, so the LinkedIn half of the brief is still open.

To check one company:

1. Open its LinkedIn page.
2. Go to **Posts**.
3. Choose the **Videos** filter.

An empty Videos tab means no native video posts.

## Companies dropped after passing the homepage check

| Reason | Companies |
|---|---|
| Acquired | Statsig, Turso, Permiso, Garden, OpenRouter (reported), Astrix Security (site redirects to Cisco), Tabnine (site redirects to Tricentis) |
| Not B2B | Sesame |
| Funding under $10M, or no reliable source found | Axiom, Airbyte, Vendr, Customer.io, Loop Returns, Zilliz, StarTree, Lindy, Meilisearch, ParadeDB, 15Five, Nango, Liveblocks, Helicone, Upstash, Svix, Zuplo, Depot, Docket and several early-stage security start-ups |

Airbyte, Vendr, Customer.io, Loop Returns, Zilliz and StarTree have most likely raised over $10M. Only estimate sites were found for them, so they were left out rather than guessed.
