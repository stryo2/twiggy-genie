import type { Metadata } from "next";
import { Anek_Latin } from "next/font/google";
import "./globals.css";

// Variable in weight and width: headings use the wide end. latin-ext has the rupee sign.
const anek = Anek_Latin({ subsets: ["latin", "latin-ext"], axes: ["wdth"], variable: "--anek", display: "swap" });

export const metadata: Metadata = {
  title: "Twiggy",
  description: "Order food by chatting with Genie. Your diet and allergies are checked on every order.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={anek.variable}>
      <body>{children}</body>
    </html>
  );
}
