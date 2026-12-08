import styles from "./page.module.css";
import SiteData from "./model/data";
import Header from "./components/Header";
import ExperimentList from "./components/ExperimentList";

export default function Home() {
  return (
    <main className={styles.main}>
      <Header />
      <div className={styles.container}>
        <ExperimentList experiments={[...SiteData].reverse()} />
      </div>
    </main>
  );
}
