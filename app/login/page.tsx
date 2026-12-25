import LoginForm from '@/components/LoginForm';
import SignedInRedirect from '@/components/SignedInRedirect';
import { googleEnabled } from '@/lib/googleEnabled';

export const dynamic = 'force-dynamic';
export default async function LoginPage() { return <><SignedInRedirect /><LoginForm google={await googleEnabled()} /></>; }
