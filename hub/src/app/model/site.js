export const basePath = process.env.NODE_ENV === "development" ? "" : "/SketchesXR";
export const siteUrl = "https://yiwenl.github.io/SketchesXR";
const description = "WebXR Sketches by Yi-Wen Lin";

export function pageMetadata({ title = "Yi-Wen Lin", path = "/", cover = "coverSketches.jpg" } = {}) {
  const pageTitle = `SketchesXR | ${title}`;
  const url = `${siteUrl}${path}`;
  const image = `${siteUrl}/${cover}`;

  return {
    title: pageTitle,
    description,
    metadataBase: new URL(`${siteUrl}/`),
    alternates: { canonical: url },
    openGraph: {
      title: pageTitle,
      type: "website",
      description,
      url,
      images: [{ url: image }],
    },
    twitter: {
      card: "summary_large_image",
      creator: "@yiwen_lin",
      title: pageTitle,
      description,
      images: [image],
    },
  };
}
