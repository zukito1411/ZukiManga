package com.zukito.zukimanga;

import java.net.URI;

/** Fixed reading sources and their image infrastructure. No general-purpose proxy. */
public final class SourcePolicy {
    private SourcePolicy() {}
    public static boolean allows(String value) {
        try {
            URI uri = new URI(value);
            String host = uri.getHost();
            if (!"https".equals(uri.getScheme()) || host == null || uri.getRawUserInfo() != null ||
                uri.getPort() != -1 || uri.getRawFragment() != null) return false;
            return host.equals("www.mangaread.org") || host.equals("mangaread.org") ||
                host.equals("mangahub.io") || host.matches("[a-z0-9-]+\\.(?:mghcdn|mghubcdn)\\.com") ||
                host.equals("mangapill.com") || host.equals("cdn.readdetectiveconan.com") ||
                host.equals("cdn.readkakegurui.com") || host.equals("weebcentral.com") || host.equals("temp.compsci88.com") ||
                host.equals("mangakatana.com") || host.equals("i1.mangakatana.com") ||
                host.equals("i2.mangakatana.com") || host.equals("i3.mangakatana.com");
        } catch (Exception ignored) { return false; }
    }
    public static String referer(String value) {
        String host = URI.create(value).getHost();
        if (host.equals("mangakatana.com") || host.matches("i[123]\\.mangakatana\\.com")) return "https://mangakatana.com/";
        if (host.equals("mangapill.com") || host.equals("cdn.readdetectiveconan.com") || host.equals("cdn.readkakegurui.com"))
            return "https://mangapill.com/";
        if (host.equals("weebcentral.com") || host.equals("temp.compsci88.com")) return "https://weebcentral.com/";
        if (host.equals("www.mangaread.org") || host.equals("mangaread.org")) return "https://www.mangaread.org/";
        if (host.equals("mangahub.io") || host.matches("[a-z0-9-]+\\.(?:mghcdn|mghubcdn)\\.com")) return "https://mangahub.io/";
        return null;
    }
}
