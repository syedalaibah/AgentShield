import "./globals.css";
export const metadata = { title: "AgentShield — AI Agent Security", description: "Evaluate AI agent security with controlled adversarial testing." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
