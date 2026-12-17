package com.pesdz.lanapp;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;

import com.pesdz.lan.LanDiscovery;

import java.util.LinkedList;

/**
 * Second discovery method (mDNS/NSD). UDP broadcast stays the main one; NSD helps on
 * networks that filter broadcasts. Everything is best-effort and never throws.
 */
final class NsdHelper {
    private static final String TYPE = "_pesdz._tcp.";

    interface Found { void onFound(LanDiscovery.HostInfo h); }

    private final NsdManager nsd;
    private NsdManager.RegistrationListener regL;
    private NsdManager.DiscoveryListener discL;
    private final LinkedList<NsdServiceInfo> queue = new LinkedList<>();
    private boolean resolving;

    NsdHelper(Context c) {
        nsd = (NsdManager) c.getApplicationContext().getSystemService(Context.NSD_SERVICE);
    }

    void register(String hostName, int port) {
        try {
            if (nsd == null) return;
            NsdServiceInfo info = new NsdServiceInfo();
            info.setServiceName(hostName);
            info.setServiceType(TYPE);
            info.setPort(port);
            regL = new NsdManager.RegistrationListener() {
                public void onRegistrationFailed(NsdServiceInfo i, int e) {}
                public void onUnregistrationFailed(NsdServiceInfo i, int e) {}
                public void onServiceRegistered(NsdServiceInfo i) {}
                public void onServiceUnregistered(NsdServiceInfo i) {}
            };
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, regL);
        } catch (Exception ignored) { regL = null; }
    }

    void unregister() {
        try { if (nsd != null && regL != null) nsd.unregisterService(regL); } catch (Exception ignored) {}
        regL = null;
    }

    void discover(final Found cb) {
        try {
            if (nsd == null) return;
            discL = new NsdManager.DiscoveryListener() {
                public void onStartDiscoveryFailed(String t, int e) {}
                public void onStopDiscoveryFailed(String t, int e) {}
                public void onDiscoveryStarted(String t) {}
                public void onDiscoveryStopped(String t) {}
                public void onServiceLost(NsdServiceInfo i) {}
                public void onServiceFound(NsdServiceInfo i) {
                    synchronized (queue) { queue.add(i); }
                    resolveNext(cb);
                }
            };
            nsd.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, discL);
        } catch (Exception ignored) { discL = null; }
    }

    void stopDiscover() {
        try { if (nsd != null && discL != null) nsd.stopServiceDiscovery(discL); } catch (Exception ignored) {}
        discL = null;
        synchronized (queue) { queue.clear(); resolving = false; }
    }

    @SuppressWarnings("deprecation")
    private void resolveNext(final Found cb) {
        final NsdServiceInfo next;
        synchronized (queue) {
            if (resolving || queue.isEmpty()) return;
            resolving = true;
            next = queue.removeFirst();
        }
        try {
            nsd.resolveService(next, new NsdManager.ResolveListener() {
                public void onResolveFailed(NsdServiceInfo i, int e) { done(cb); }
                public void onServiceResolved(NsdServiceInfo i) {
                    try {
                        if (i.getHost() != null) {
                            LanDiscovery.HostInfo h = new LanDiscovery.HostInfo();
                            h.name = i.getServiceName();
                            h.ip = i.getHost().getHostAddress();
                            h.port = i.getPort();
                            h.players = 1;
                            h.max = 2;
                            h.pingMs = -1;
                            cb.onFound(h);
                        }
                    } finally { done(cb); }
                }
            });
        } catch (Exception e) { done(cb); }
    }

    private void done(Found cb) {
        synchronized (queue) { resolving = false; }
        resolveNext(cb);
    }
}
