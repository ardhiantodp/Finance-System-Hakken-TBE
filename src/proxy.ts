import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { anonKey, supabaseUrl } from "./lib/supabase/env";

/** Keeps the login session fresh and sends visitors who are not signed in to /login. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  let url: string;
  let key: string;
  try {
    url = supabaseUrl();
    key = anonKey();
  } catch (err) {
    // Show the setup problem instead of a bare "Internal Server Error".
    const message = err instanceof Error ? err.message : String(err);
    return new NextResponse(`Pengaturan server belum lengkap: ${message}\nPerbaiki di Vercel > Settings > Environment Variables, lalu Redeploy.`, {
      status: 500,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  if (!data.user && !request.nextUrl.pathname.startsWith("/login")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
