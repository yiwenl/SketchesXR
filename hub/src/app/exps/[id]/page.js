import styles from "../../styles/Experiments.module.css";
import Link from "next/link";

import SiteData from "../../model/data";

import { notFound } from "next/navigation";
import { pageMetadata, siteUrl } from "../../model/site";

export const dynamicParams = false;

function getExperiment(id) {
  if (!/^(0|[1-9]\d*)$/.test(id) || !SiteData[Number(id)]) notFound();
  return SiteData[Number(id)];
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const { title, cover } = getExperiment(id);
  return pageMetadata({ title, cover, path: `/exps/${id}` });
}

export default async function ExperimentPage({ params }) {
  const { id } = await params;
  const { url, title } = getExperiment(id);
  const experimentUrl = new URL(url, siteUrl);
  // Development uses the published sketches; staged production previews are self-contained.
  const src = process.env.NODE_ENV === "development" ? experimentUrl.href : experimentUrl.pathname;
  return (
    <div>
      <Link href="/" className={styles.closeButton} aria-label="Back to gallery">
        <svg width="512px" height="512px" viewBox="0 0 512 512" aria-hidden="true">
          <path
            d="M437.5,386.6L306.9,256l130.6-130.6c14.1-14.1,14.1-36.8,0-50.9c-14.1-14.1-36.8-14.1-50.9,0L256,205.1L125.4,74.5
            c-14.1-14.1-36.8-14.1-50.9,0c-14.1,14.1-14.1,36.8,0,50.9L205.1,256L74.5,386.6c-14.1,14.1-14.1,36.8,0,50.9
            c14.1,14.1,36.8,14.1,50.9,0L256,306.9l130.6,130.6c14.1,14.1,36.8,14.1,50.9,0C451.5,423.4,451.5,400.6,437.5,386.6z"
          />
        </svg>
      </Link>
      <iframe
        src={src}
        title={title}
        allow="xr-spatial-tracking; fullscreen"
        allowFullScreen
        className={styles.experimentContainer}
      />
    </div>
  );
}

export function generateStaticParams() {
  return SiteData.map((_, index) => ({ id: index.toString() }));
}
