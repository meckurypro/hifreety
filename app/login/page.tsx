import LoginForm from '@/components/LoginForm';
import { googleEnabled } from '@/lib/googleEnabled';

export const dynamic = 'force-dynamic';
export default async function LoginPage() { return <LoginForm google={await googleEnabled()} />; }
