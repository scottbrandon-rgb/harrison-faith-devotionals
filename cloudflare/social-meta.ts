// GET /read/:slug/:day — the app's page with Open Graph tags added, so shared
// links get a rich preview. React loads and takes over normally.
import { ogData } from "./og-data";

function escAttr(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function buildMetaTags(
  entry: {
    weekTitle: string;
    sermonSeries: string;
    dayTitle: string;
    reference: string;
    dayNum: number;
  },
  imageUrl: string,
  pageUrl: string
): string {
  const title = `${entry.weekTitle} · Day ${entry.dayNum} — Harrison Faith`;
  const description = `${entry.dayTitle} | ${entry.reference} | A daily devotional from Harrison Faith Church.`;

  return `
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Harrison Faith Devotionals" />
  <meta property="og:title" content="${escAttr(title)}" />
  <meta property="og:description" content="${escAttr(description)}" />
  <meta property="og:image" content="${escAttr(imageUrl)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:url" content="${escAttr(pageUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escAttr(title)}" />
  <meta name="twitter:description" content="${escAttr(description)}" />
  <meta name="twitter:image" content="${escAttr(imageUrl)}" />`;
}

export async function socialMeta(request: Request, assets: Fetcher): Promise<Response> {
  const url = new URL(request.url);
  const [, slug, dayNum] = url.pathname.split("/").filter(Boolean);
  const entry = ogData[`${slug}/${dayNum}`];
  if (!entry) return assets.fetch(request);

  const response = await assets.fetch(new Request(new URL("/", url)));
  const metaTags = buildMetaTags(
    entry,
    `${url.origin}/og-image/${slug}/${dayNum}`,
    `${url.origin}/read/${slug}/${dayNum}`
  );
  const html = (await response.text()).replace("</head>", `${metaTags}\n  </head>`);
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, must-revalidate" },
  });
}
