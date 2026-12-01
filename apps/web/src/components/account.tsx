import { WalletButton } from "@/components/wallet";
import { getJson } from "@/lib/api";
import { getMe } from "@/lib/session";

// Header control: who is signed in, or the button to connect the wallet. Renders nothing when
// the daemon is down or runs with sign-in off.
export async function Account() {
  const [config, me] = await Promise.all([getJson<{ chainId: string; signIn: boolean; insecure: boolean }>("/auth/config"), getMe()]);
  if (!config?.signIn) return null;
  return <WalletButton me={me} chainId={config.chainId} insecure={config.insecure} />;
}
