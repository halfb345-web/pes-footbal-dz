package com.pesdz.lan;

import java.util.*;
import java.util.concurrent.*;

/** Loopback self-test: java -cp out com.pesdz.lan.LanSelfTest (exit code 0 = pass). */
public class LanSelfTest {
    static int fails = 0;

    static void check(String what, boolean ok) {
        System.out.println((ok ? "PASS " : "FAIL ") + what);
        if (!ok) fails++;
    }

    static <T> T await(BlockingQueue<T> q, long ms) throws InterruptedException { return q.poll(ms, TimeUnit.MILLISECONDS); }

    public static void main(String[] a) throws Exception {
        final int PORT = 48556, DPORT = 48555;
        final BlockingQueue<String> hostEv = new LinkedBlockingQueue<>();
        final BlockingQueue<byte[]> hostRel = new LinkedBlockingQueue<>(), hostFast = new LinkedBlockingQueue<>();
        final BlockingQueue<byte[]> cliRel = new LinkedBlockingQueue<>(), cliFast = new LinkedBlockingQueue<>();
        final BlockingQueue<String> cliState = new LinkedBlockingQueue<>();

        LanHost host = new LanHost("Host-DZ", PORT, DPORT, new LanAdapter() {
            public void onPeer(Peer e, String n) { hostEv.add(e + ":" + n); }
            public void onReliable(int t, byte[] d) { hostRel.add(d); }
            public void onFast(int t, int s, byte[] d) { hostFast.add(d); }
        });
        host.start();

        // 1. discovery
        final List<LanDiscovery.HostInfo> found = new CopyOnWriteArrayList<>();
        final CountDownLatch done = new CountDownLatch(1);
        new LanDiscovery().addTarget("127.0.0.1").start(DPORT, 1500, new LanDiscovery.Callback() {
            public void onFound(LanDiscovery.HostInfo h) { found.add(h); }
            public void onDone() { done.countDown(); }
        });
        done.await(3, TimeUnit.SECONDS);
        check("discovery finds room (" + found.size() + " path(s): broadcast + unicast)", found.size() >= 1 && found.get(0).name.equals("Host-DZ")
                && found.get(0).port == PORT && found.get(0).players == 1);

        // 2. connect by IP
        LanClient c = new LanClient("Guest-DZ", new LanAdapter() {
            public void onState(State s, String i) { cliState.add(s.name()); }
            public void onReliable(int t, byte[] d) { cliRel.add(d); }
            public void onFast(int t, int s, byte[] d) { cliFast.add(d); }
        });
        c.connect("127.0.0.1", PORT);
        check("host sees JOINED", "JOINED:Guest-DZ".equals(await(hostEv, 3000)));
        Thread.sleep(300);
        check("client CONNECTED", c.isConnected());

        // 3. reliable both ways + compression (big payload)
        byte[] big = new byte[5000];
        Arrays.fill(big, (byte) 7);
        c.sendReliable(40, big);
        byte[] r = await(hostRel, 2000);
        check("TCP guest->host (compressed 5000B)", r != null && r.length == 5000 && r[4999] == 7);
        host.sendReliable(41, "hello".getBytes());
        r = await(cliRel, 2000);
        check("TCP host->guest", r != null && new String(r).equals("hello"));

        // 4. fast both ways
        c.sendFast(50, new byte[]{1, 2, 3});
        r = await(hostFast, 2000);
        check("UDP guest->host", r != null && r.length == 3 && r[2] == 3);
        Thread.sleep(1200); // let a ping teach the host the UDP address
        host.sendFast(51, new byte[]{9});
        r = await(cliFast, 2000);
        check("UDP host->guest", r != null && r[0] == 9);

        // 5. ping + clock sync
        Thread.sleep(1500);
        check("ping measured (" + c.getPingMs() + " ms)", c.getPingMs() >= 1 && c.getPingMs() < 100);
        check("clock offset small", Math.abs(c.hostTimeMillis() - System.currentTimeMillis()) < 50);
        check("host got guest ping", host.getPeerPing() >= 0);

        // 6. second guest rejected while slot is taken
        LanClient c2 = new LanClient("Intruder", new LanAdapter() {
            public void onState(State s, String i) { cliState.add("C2:" + s + ":" + i); }
        });
        cliState.clear();
        c2.connect("127.0.0.1", PORT);
        String st; boolean rejected = false;
        long end = System.currentTimeMillis() + 3000;
        while (System.currentTimeMillis() < end && (st = await(cliState, 500)) != null)
            if (st.startsWith("C2:DISCONNECTED:rejected")) { rejected = true; break; }
        check("3rd phone rejected (room full)", rejected);

        // 7. drop + auto reconnect keeps the slot
        hostEv.clear();
        c.debugDropConnection();
        check("host sees LOST", ("LOST:Guest-DZ").equals(await(hostEv, 3000)));
        check("host sees RESUMED", ("RESUMED:Guest-DZ").equals(await(hostEv, 6000)));
        Thread.sleep(300);
        check("client CONNECTED again", c.isConnected());
        c.sendReliable(42, new byte[]{5});
        r = await(hostRel, 2000);
        check("TCP works after resume", r != null && r[0] == 5);

        // 8. snapshot interpolation / lag compensation
        SnapshotBuffer sb = new SnapshotBuffer();
        sb.add(1000, new float[]{0, 0});
        sb.add(1100, new float[]{10, 20});
        float[] m = sb.sample(1050);
        check("interpolation", Math.abs(m[0] - 5) < 1e-3 && Math.abs(m[1] - 10) < 1e-3);
        float[] ex = sb.sample(1150);
        check("extrapolation", Math.abs(ex[0] - 15) < 1e-3);
        float[] lc = sb.at(1025);
        check("lag compensation rewind", Math.abs(lc[0] - 2.5f) < 1e-3);
        check("no extrapolation in at()", Math.abs(sb.at(1500)[0] - 10) < 1e-3);

        // 9. prediction + reconciliation (1D movement, speed = input)
        Prediction<Float, Float> p = new Prediction<>(0f, (s, in, dt) -> s + in * dt);
        int s1 = p.predict(1f, 1f), s2 = p.predict(1f, 1f), s3 = p.predict(1f, 1f);
        check("predict locally", Math.abs(p.state() - 3f) < 1e-4);
        Float rec = p.reconcile(s1, 1.5f); // host moved a bit differently for input 1
        check("reconcile replays unacked", Math.abs(rec - 3.5f) < 1e-4 && s2 < s3);

        // 10. quantized packet
        byte[] pk = new PacketWriter().putQuant(52.5f, 0, 105).putString("دز").putInt(7).toBytes();
        PacketReader pr = new PacketReader(pk);
        check("quantization", Math.abs(pr.getQuant(0, 105) - 52.5f) < 0.01f && pr.getString().equals("دز") && pr.getInt() == 7);

        // 11. clean leave
        hostEv.clear();
        c.disconnect();
        check("host sees LEFT", ("LEFT:Guest-DZ").equals(await(hostEv, 3000)));
        host.stop();

        System.out.println(fails == 0 ? "ALL PASSED" : fails + " FAILED");
        System.exit(fails == 0 ? 0 : 1);
    }
}
