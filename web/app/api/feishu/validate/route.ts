import { NextResponse } from 'next/server';
import { errorMessage, getTenantAccessToken } from '@/lib/server/feishu';

export async function POST(req: Request) {
  try {
    const { appId, appSecret } = await req.json();
    if (!appId || !appSecret) {
      return NextResponse.json({ ok: false, error: '请填写 App ID 和 App Secret' }, { status: 400 });
    }
    await getTenantAccessToken(appId, appSecret);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: errorMessage(e) }, { status: 502 });
  }
}
