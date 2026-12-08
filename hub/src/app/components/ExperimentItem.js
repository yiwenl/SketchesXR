"use client";
import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import styles from "../styles/Experiments.module.css";
import { basePath } from "../model/site";

const ExperimentItem = ({ index, experiment: { cover, video, title } }) => {
  const [hovered, setHovered] = useState(false);
  const onMouseEnter = () => {
    setHovered(true);
  };
  const onMouseLeave = () => {
    setHovered(false);
  };

  return (
    <div
      className={styles.itemContainer}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <Link href={`/exps/${index}`} onFocus={onMouseEnter} onBlur={onMouseLeave}>
        <div
          className={styles.imageWrapper}
          style={{
            width: 280,
            height: 280,
          }}
        >
          <Image src={`${basePath}/${cover}`} alt={title} fill sizes="280px" />
          {hovered && (
            <Image
              src={`${basePath}/${video}`}
              className={styles.videoContainer}
              alt=""
              width={280}
              height={280}
              unoptimized={true}
            ></Image>
          )}
        </div>
      </Link>
    </div>
  );
};

export default ExperimentItem;
