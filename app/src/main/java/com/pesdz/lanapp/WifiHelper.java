package com.pesdz.lanapp;

import android.content.Context;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;

/** Wi-Fi signal + multicast/high-performance locks (so broadcasts are not filtered). */
final class WifiHelper {
    private final WifiManager wm;
    private WifiManager.MulticastLock multicast;
    private WifiManager.WifiLock wifiLock;

    WifiHelper(Context c) {
        wm = (WifiManager) c.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    }

    /** 0..4, or -1 when not joined to a Wi-Fi network (e.g. this phone is the hotspot). */
    @SuppressWarnings("deprecation")
    int signalLevel() {
        try {
            if (wm == null || !wm.isWifiEnabled()) return -1;
            WifiInfo i = wm.getConnectionInfo();
            if (i == null || i.getNetworkId() == -1) return -1;
            return WifiManager.calculateSignalLevel(i.getRssi(), 5);
        } catch (Exception e) {
            return -1;
        }
    }

    void acquire() {
        try {
            if (wm == null) return;
            if (multicast == null) {
                multicast = wm.createMulticastLock("pesdz-lan");
                multicast.setReferenceCounted(false);
            }
            if (!multicast.isHeld()) multicast.acquire();
            if (wifiLock == null) {
                wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "pesdz-lan");
                wifiLock.setReferenceCounted(false);
            }
            if (!wifiLock.isHeld()) wifiLock.acquire();
        } catch (Exception ignored) {}
    }

    void release() {
        try {
            if (multicast != null && multicast.isHeld()) multicast.release();
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Exception ignored) {}
    }
}
