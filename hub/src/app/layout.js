import "./globals.css";
import { pageMetadata } from "./model/site";

export const metadata = pageMetadata();
export const viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
