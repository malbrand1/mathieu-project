
import "./globals.css";
export const metadata = { title: "Webcam Wavy Silhouette", description: "9:16 WebGL neon silhouette" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
