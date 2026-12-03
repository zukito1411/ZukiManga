package com.zukito.zukimanga;

import java.net.URI;

/** Only the fixed MangaDex API and its image infrastructure use native requests. */
public final class SourcePolicy {
    private SourcePolicy() {}
    public static boolean allows(String value) {
        try {
            URI uri = new URI(value);
            String host = uri.getHost();
            if (!"https".equals(uri.getScheme()) || host == null || uri.getRawUserInfo() != null ||
                uri.getPort() != -1 || uri.getRawFragment() != null) return false;
            return host.equals("api.mangadex.org") || host.equals("uploads.mangadex.org") ||
                (host.endsWith(".mangadex.network") && host.matches("[a-zA-Z0-9.-]+"));
        } catch (Exception ignored) { return false; }
    }
}
