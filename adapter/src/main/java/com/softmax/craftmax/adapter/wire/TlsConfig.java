package com.softmax.craftmax.adapter.wire;

import java.nio.file.*;
import java.security.KeyStore;
import javax.net.ssl.*;

/** Operator-owned PKCS12 stores; passwords read from files, never argv/logs. */
public final class TlsConfig {
    private TlsConfig() {}
    public static SSLContext load(Path keys, Path passwordFile, Path trust) throws Exception {
        char[] password = Files.readString(passwordFile).strip().toCharArray();
        try {
            KeyStore keyStore = KeyStore.getInstance("PKCS12");
            try (var in = Files.newInputStream(keys)) { keyStore.load(in, password); }
            var km = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            km.init(keyStore, password);
            KeyStore trustStore = KeyStore.getInstance("PKCS12");
            try (var in = Files.newInputStream(trust)) { trustStore.load(in, password); }
            var tm = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()); tm.init(trustStore);
            var context = SSLContext.getInstance("TLS"); context.init(km.getKeyManagers(), tm.getTrustManagers(), null);
            return context;
        } finally { java.util.Arrays.fill(password, '\0'); }
    }
}
