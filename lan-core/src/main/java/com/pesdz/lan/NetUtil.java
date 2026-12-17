package com.pesdz.lan;

import java.net.*;
import java.util.*;

public final class NetUtil {
    private NetUtil() {}

    /** All non-loopback IPv4 addresses of this device (Wi-Fi, hotspot "ap0", ...). */
    public static List<String> localIPv4() {
        List<String> out = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> e = NetworkInterface.getNetworkInterfaces();
            while (e != null && e.hasMoreElements()) {
                NetworkInterface n = e.nextElement();
                if (!n.isUp() || n.isLoopback()) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) {
                    InetAddress ad = a.getAddress();
                    if (ad instanceof Inet4Address && !ad.isLoopbackAddress()) out.add(ad.getHostAddress());
                }
            }
        } catch (SocketException ignored) {}
        return out;
    }

    /** The address to show to the other player (hotspot 192.168.x.1 first). */
    public static String bestLocalIp() {
        List<String> all = localIPv4();
        for (String ip : all) if (ip.startsWith("192.168.43.")) return ip;
        for (String ip : all) if (ip.startsWith("192.168.")) return ip;
        for (String ip : all) if (ip.startsWith("10.") || ip.startsWith("172.")) return ip;
        return all.isEmpty() ? "0.0.0.0" : all.get(0);
    }

    public static List<InetAddress> broadcastAddresses() {
        List<InetAddress> out = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> e = NetworkInterface.getNetworkInterfaces();
            while (e != null && e.hasMoreElements()) {
                NetworkInterface n = e.nextElement();
                if (!n.isUp() || n.isLoopback()) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) {
                    if (a.getBroadcast() != null) out.add(a.getBroadcast());
                }
            }
        } catch (SocketException ignored) {}
        return out;
    }
}
