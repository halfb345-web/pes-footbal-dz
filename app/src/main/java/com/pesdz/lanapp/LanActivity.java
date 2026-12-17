package com.pesdz.lanapp;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.pesdz.lan.LanAdapter;
import com.pesdz.lan.LanClient;
import com.pesdz.lan.LanDiscovery;
import com.pesdz.lan.LanHost;
import com.pesdz.lan.NetUtil;
import com.pesdz.lan.Proto;
import com.pesdz.lan.State;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.Charset;
import java.util.HashSet;
import java.util.LinkedList;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Local multiplayer lobby: create / search / connect by IP / status / ping / signal / reconnect. */
public class LanActivity extends Activity {
    private static final int MSG_TEST = Proto.USER;      // reliable test message
    private static final int FAST_TEST = Proto.USER + 1; // fast test message
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private final Set<String> roomKeys = new HashSet<>();
    private final LinkedList<String> logLines = new LinkedList<>();

    private LanHost host;
    private LanClient client;
    private LanDiscovery scan;
    private NsdHelper nsd;
    private WifiHelper wifi;

    private TextView statusTv, ipTv, pingTv, signalTv, logTv;
    private LinearLayout rooms;
    private EditText ipEt;
    private String lastIp;
    private int lastPort = Proto.GAME_PORT;
    private volatile int lastPing = -1;
    private String myName = Build.MODEL == null ? "Player" : Build.MODEL;

    // ------------------------------------------------------------ network events

    private final LanAdapter listener = new LanAdapter() {
        @Override public void onState(final State s, final String info) {
            ui.post(new Runnable() { public void run() { showState(s, info); } });
        }
        @Override public void onPeer(final Peer e, final String name) {
            ui.post(new Runnable() { public void run() {
                switch (e) {
                    case JOINED: log("انضم اللاعب: " + name); break;
                    case LOST: log("انقطع " + name + " — المباراة محفوظة بانتظار عودته"); break;
                    case RESUMED: log("عاد " + name + " — تابعوا اللعب"); break;
                    case LEFT: log("غادر " + name); break;
                }
            } });
        }
        @Override public void onPing(int rttMs) { lastPing = rttMs; }
        @Override public void onReliable(int type, final byte[] d) {
            if (type == MSG_TEST) ui.post(new Runnable() { public void run() { log("TCP ← " + new String(d, UTF8)); } });
        }
        @Override public void onFast(int type, int seq, final byte[] d) {
            if (type == FAST_TEST && d.length >= 8) {
                final long sent = ByteBuffer.wrap(d).getLong();
                ui.post(new Runnable() { public void run() { log("UDP ← #" + (System.currentTimeMillis() - sent) + "ms"); } });
            }
        }
    };

    // ------------------------------------------------------------ lifecycle

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        wifi = new WifiHelper(this);
        nsd = new NsdHelper(this);
        setContentView(buildUi());
        showState(State.IDLE, "");
        ui.postDelayed(ticker, 1000);
    }

    @Override protected void onDestroy() {
        ui.removeCallbacks(ticker);
        stopAll();
        net.shutdown();
        super.onDestroy();
    }

    private final Runnable ticker = new Runnable() {
        public void run() {
            int ping = host != null && host.hasPeer() ? host.getPeerPing()
                    : client != null && client.isConnected() ? client.getPingMs() : -1;
            pingTv.setText("Ping: " + (ping >= 0 ? ping + " ms" : "—"));
            int lvl = wifi.signalLevel();
            signalTv.setText("الإشارة: " + (lvl < 0 ? "— (نقطة اتصال/غير Wi-Fi)" : bars(lvl)));
            ui.postDelayed(this, 1000);
        }
    };

    // ------------------------------------------------------------ actions

    private void createMatch() {
        stopAll();
        wifi.acquire();
        final String name = myName;
        net.execute(new Runnable() { public void run() {
            final LanHost h = new LanHost(name, listener);
            try {
                h.start();
                host = h;
                nsd.register(name, h.getPort());
                ui.post(new Runnable() { public void run() {
                    ipTv.setText("عنوان IP الخاص بك: " + NetUtil.bestLocalIp() + "\nأعطه للاعب الآخر");
                } });
            } catch (final IOException e) {
                ui.post(new Runnable() { public void run() { showState(State.DISCONNECTED, "تعذّر إنشاء المباراة: " + e.getMessage()); } });
            }
        } });
    }

    private void searchMatches() {
        stopAll();
        wifi.acquire();
        rooms.removeAllViews();
        roomKeys.clear();
        statusTv.setText("جارٍ البحث عن مباريات…");
        scan = new LanDiscovery();
        scan.start(Proto.DISCOVERY_PORT, 6000, new LanDiscovery.Callback() {
            public void onFound(final LanDiscovery.HostInfo h) { ui.post(new Runnable() { public void run() { addRoom(h); } }); }
            public void onDone() {
                ui.post(new Runnable() { public void run() {
                    if (roomKeys.isEmpty()) statusTv.setText("لا توجد مباريات. جرّب «الاتصال عبر IP»");
                } });
            }
        });
        nsd.discover(new NsdHelper.Found() {
            public void onFound(final LanDiscovery.HostInfo h) { ui.post(new Runnable() { public void run() { addRoom(h); } }); }
        });
    }

    private void addRoom(final LanDiscovery.HostInfo h) {
        if (!roomKeys.add(h.ip + ":" + h.port)) return;
        Button r = button("🏟 " + h.name + "\n" + h.ip + "  •  " + (h.pingMs >= 0 ? h.pingMs + " ms" : "—")
                + "  •  " + h.players + "/" + h.max, 0xFF1F6F3F);
        r.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { connectTo(h.ip, h.port); } });
        rooms.addView(r);
        statusTv.setText("وُجدت " + roomKeys.size() + " مباراة — اضغط للانضمام");
    }

    private void connectByIp() {
        String ip = ipEt.getText().toString().trim();
        if (ip.length() == 0) { statusTv.setText("اكتب عنوان IP أولاً، مثل 192.168.43.1"); return; }
        connectTo(ip, Proto.GAME_PORT);
    }

    private void connectTo(final String ip, final int port) {
        stopAll();
        wifi.acquire();
        lastIp = ip;
        lastPort = port;
        final String name = myName;
        net.execute(new Runnable() { public void run() {
            LanClient c = new LanClient(name, listener);
            client = c;
            c.connect(ip, port);
        } });
    }

    private void reconnect() {
        if (lastIp == null) { statusTv.setText("لا يوجد اتصال سابق لإعادته"); return; }
        connectTo(lastIp, lastPort);
    }

    private void sendTest() {
        final LanHost h = host;
        final LanClient c = client;
        final byte[] text = ("مرحبا من " + myName).getBytes(UTF8);
        final byte[] ts = ByteBuffer.allocate(8).putLong(System.currentTimeMillis()).array();
        net.execute(new Runnable() { public void run() {
            if (h != null && h.hasPeer()) { h.sendReliable(MSG_TEST, text); h.sendFast(FAST_TEST, ts); }
            else if (c != null && c.isConnected()) { c.sendReliable(MSG_TEST, text); c.sendFast(FAST_TEST, ts); }
        } });
        log("أُرسل اختبار TCP + UDP");
    }

    private void stopAll() {
        if (scan != null) { scan.stop(); scan = null; }
        nsd.stopDiscover();
        nsd.unregister();
        final LanHost h = host;
        final LanClient c = client;
        host = null;
        client = null;
        if (h != null || c != null) {
            net.execute(new Runnable() { public void run() {
                if (h != null) h.stop();
                if (c != null) c.disconnect();
            } });
        }
        wifi.release();
    }

    // ------------------------------------------------------------ UI

    private void showState(State s, String info) {
        switch (s) {
            case IDLE: statusTv.setText("غير متصل"); break;
            case HOSTING: statusTv.setText("● بانتظار لاعب آخر…"); break;
            case CONNECTING: statusTv.setText("جارٍ الاتصال… " + info); break;
            case CONNECTED: statusTv.setText("● متصل ✔  " + info); break;
            case RECONNECTING: statusTv.setText("انقطع الاتصال — جارٍ إعادة الاتصال تلقائياً…"); break;
            case DISCONNECTED: statusTv.setText("انقطع الاتصال: " + info); break;
        }
    }

    private void log(String line) {
        logLines.add(line);
        while (logLines.size() > 8) logLines.removeFirst();
        StringBuilder sb = new StringBuilder();
        for (String l : logLines) sb.append(l).append('\n');
        logTv.setText(sb.toString());
    }

    private static String bars(int lvl) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 5; i++) sb.append(i <= lvl ? '▮' : '▯');
        return sb.toString();
    }

    private View buildUi() {
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(0xFF0D1B2A);
        sv.setFillViewport(true);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(16), dp(24), dp(16), dp(24));
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        sv.addView(root, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        root.addView(text("اللعب المحلي بين هاتفين", 22, Color.WHITE, true));
        root.addView(text("بدون إنترنت — Hotspot أو نفس شبكة Wi-Fi", 13, 0xFF9FB3C8, false));

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackgroundColor(0xFF1B263B);
        card.setPadding(dp(14), dp(12), dp(14), dp(12));
        statusTv = text("", 16, Color.WHITE, true);
        ipTv = text("", 15, 0xFFFFD166, true);
        pingTv = text("Ping: —", 14, 0xFFCAD2C5, false);
        signalTv = text("الإشارة: —", 14, 0xFFCAD2C5, false);
        card.addView(statusTv);
        card.addView(ipTv);
        card.addView(pingTv);
        card.addView(signalTv);
        root.addView(card, lp(12));

        Button create = button("إنشاء مباراة", 0xFF2D6A4F);
        create.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { createMatch(); } });
        Button search = button("البحث عن مباريات", 0xFF1D70B8);
        search.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { searchMatches(); } });
        root.addView(create, lp(12));
        root.addView(search, lp(8));

        rooms = new LinearLayout(this);
        rooms.setOrientation(LinearLayout.VERTICAL);
        root.addView(rooms, lp(8));

        root.addView(text("الاتصال عبر IP", 14, 0xFF9FB3C8, false), lp(16));
        ipEt = new EditText(this);
        ipEt.setHint("192.168.43.1");
        ipEt.setHintTextColor(0xFF6B7C93);
        ipEt.setTextColor(Color.WHITE);
        ipEt.setInputType(InputType.TYPE_CLASS_TEXT);
        ipEt.setSingleLine(true);
        ipEt.setLayoutDirection(View.LAYOUT_DIRECTION_LTR);
        ipEt.setGravity(Gravity.CENTER);
        root.addView(ipEt, lp(4));
        Button connect = button("اتصال", 0xFF7B2CBF);
        connect.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { connectByIp(); } });
        root.addView(connect, lp(4));

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        Button re = button("إعادة الاتصال", 0xFFB5651D);
        re.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { reconnect(); } });
        Button off = button("قطع", 0xFF9D0208);
        off.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { stopAll(); showState(State.IDLE, ""); ipTv.setText(""); } });
        row.addView(re, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        row.addView(off, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
        root.addView(row, lp(8));

        Button test = button("اختبار الإرسال (TCP + UDP)", 0xFF3A506B);
        test.setOnClickListener(new View.OnClickListener() { public void onClick(View v) { sendTest(); } });
        root.addView(test, lp(12));
        logTv = text("", 12, 0xFFB8C4D6, false);
        root.addView(logTv, lp(8));
        return sv;
    }

    private LinearLayout.LayoutParams lp(int topDp) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(topDp);
        return p;
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD);
        return t;
    }

    private Button button(String s, int color) {
        Button b = new Button(this);
        b.setText(s);
        b.setTextColor(Color.WHITE);
        b.setBackgroundColor(color);
        b.setAllCaps(false);
        b.setPadding(dp(12), dp(14), dp(12), dp(14));
        return b;
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
