package com.sahrae.entertainment;

import android.media.audiofx.Equalizer;
import android.media.audiofx.LoudnessEnhancer;
import android.media.audiofx.Virtualizer;

/**
 * The equaliser, in Android's own audio effects.
 *
 * A song plays inside YouTube's player, in a frame whose sound never passes
 * through Sahrae's page, so nothing in the page can shape it. These effects sit
 * on the phone's audio output instead (session 0, the output mix), after the
 * player, so they shape YouTube, podcasts and radio alike. Needs only
 * MODIFY_AUDIO_SETTINGS, an install-time permission.
 *
 * The output mix is the whole phone's, so they are held only while Sahrae is
 * playing music or a podcast: another app's sound is never touched, not even
 * after pausing here. Android can refuse any of the three on a given phone, so
 * each stands alone and the Music report says which took.
 *
 * Bass and treble are both drawn into the equaliser's own bands (2026-12-05). Android's
 * BassBoost effect, used before, is switched off on the built-in speaker by Android's own
 * effects engine (and by many makers'), so Bass + did nothing there. What the bands give up in headroom is
 * given back through the loudness enhancer, which limits as it lifts, so a boost is
 * heard as a boost and not as the whole song getting quieter.
 */
final class AudioFx {
    private AudioFx() {}

    /** The page's five sliders, in Hz (src/services/eq.ts). */
    private static final int[] SLIDER_HZ = {60, 230, 910, 3600, 14000};
    private static final int PRIORITY = 1000;
    private static final int SESSION_OUTPUT_MIX = 0;

    private static Equalizer eq;
    private static Virtualizer virtualizer;
    private static LoudnessEnhancer loudness;

    private static boolean on = false;
    private static boolean playing = false;
    private static int[] bands = new int[5];
    private static int bass, spatial, loud, treble, boost;
    /** The treble shelf (src/services/eqCore.ts): from 5 kHz up, at most +8 dB. */
    private static final double TREBLE_HZ = 5000;
    private static final int TREBLE_MAX_MB = 800;
    /** Volume boost: at most +6 dB, through the loudness enhancer, which limits as it lifts. */
    private static final int BOOST_MAX_MB = 600;
    /** The bass shelf (src/services/eqCore.ts): 110 Hz and below, at most +9 dB. */
    private static final double BASS_HZ = 110;
    private static final int BASS_MAX_MB = 900;
    /** What the equaliser took off the whole curve for headroom, put back after it. */
    private static int makeup = 0;
    private static Boolean capable;

    /** Can this phone put an equaliser on its output at all? Asked once. */
    static synchronized boolean capable() {
        if (capable == null) {
            try {
                Equalizer probe = new Equalizer(0, SESSION_OUTPUT_MIX);
                probe.release();
                capable = true;
            } catch (Throwable t) {
                capable = false;
                MainActivity.bgLog("This phone refused an equaliser on its output: " + t.getClass().getSimpleName());
            }
        }
        return capable;
    }

    static synchronized void set(boolean enabled, int[] gains, int bassLevel, int spatialLevel, int loudGain, int trebleLevel, int boostMb) {
        on = enabled;
        if (gains.length == 5) bands = gains;
        bass = bassLevel;
        spatial = spatialLevel;
        loud = loudGain;
        treble = Math.max(0, Math.min(1000, trebleLevel));
        boost = Math.max(0, Math.min(BOOST_MAX_MB, boostMb));
        sync();
    }

    /** Sahrae started or stopped playing (MainActivity, /__bgaudio). */
    static synchronized void playing(boolean nowPlaying) {
        if (playing == nowPlaying) return;
        playing = nowPlaying;
        sync();
    }

    static synchronized void release() {
        playing = false;
        releaseAll();
    }

    private static void sync() {
        if (!on || !playing || !capable()) { releaseAll(); return; }
        applyEqualizer();
        applySpatial();
        applyLoudness();
    }

    /** The sliders' curve at a frequency, read on a log scale, so a phone with other bands still follows it. */
    private static int gainAt(int hz) {
        if (hz <= SLIDER_HZ[0]) return bands[0];
        for (int i = 1; i < SLIDER_HZ.length; i++) {
            if (hz <= SLIDER_HZ[i]) {
                double span = Math.log(SLIDER_HZ[i]) - Math.log(SLIDER_HZ[i - 1]);
                double at = (Math.log(hz) - Math.log(SLIDER_HZ[i - 1])) / span;
                return (int) Math.round(bands[i - 1] + (bands[i] - bands[i - 1]) * at);
            }
        }
        return bands[bands.length - 1];
    }

    /** The treble shelf at a frequency, first-order, as eqCore.trebleAtMb gives it. */
    private static int trebleAt(int hz) {
        double h2 = (double) hz * hz;
        return (int) Math.round(treble / 1000.0 * TREBLE_MAX_MB * h2 / (h2 + TREBLE_HZ * TREBLE_HZ));
    }

    /** The bass shelf at a frequency, first-order, as eqCore.bassAtMb gives it. */
    private static int bassAt(int hz) {
        double h2 = (double) hz * hz, f2 = BASS_HZ * BASS_HZ;
        return (int) Math.round(Math.max(0, Math.min(1000, bass)) / 1000.0 * BASS_MAX_MB * f2 / (h2 + f2));
    }

    private static void applyEqualizer() {
        try {
            boolean fresh = eq == null;
            if (fresh) eq = new Equalizer(PRIORITY, SESSION_OUTPUT_MIX);
            short[] range = eq.getBandLevelRange();
            short count = eq.getNumberOfBands();
            // Boosting every band at once clips. Half the highest boost comes off the whole curve.
            int[] want = new int[count];
            int peak = 0;
            for (short i = 0; i < count; i++) {
                int hz = eq.getCenterFreq(i) / 1000;
                want[i] = gainAt(hz) + bassAt(hz) + trebleAt(hz);
                peak = Math.max(peak, want[i]);
            }
            int headroom = peak / 2;
            makeup = headroom;
            for (short i = 0; i < count; i++) {
                int gain = want[i] - headroom;
                eq.setBandLevel(i, (short) Math.max(range[0], Math.min(range[1], gain)));
            }
            eq.setEnabled(true);
            if (fresh) MainActivity.bgLog("Equalizer on: " + count + " bands on the phone's output");
        } catch (Throwable t) {
            MainActivity.bgLog("Equalizer failed: " + t.getClass().getSimpleName());
            makeup = 0;
            releaseEq();
        }
    }

    private static void applySpatial() {
        try {
            if (spatial <= 0) { releaseVirtualizer(); return; }
            if (virtualizer == null) virtualizer = new Virtualizer(PRIORITY, SESSION_OUTPUT_MIX);
            if (virtualizer.getStrengthSupported()) virtualizer.setStrength((short) Math.max(0, Math.min(1000, spatial)));
            virtualizer.setEnabled(true);
        } catch (Throwable t) {
            MainActivity.bgLog("Spatial not available: " + t.getClass().getSimpleName());
            releaseVirtualizer();
        }
    }

    private static void applyLoudness() {
        try {
            // Loudness, Volume Boost and the equaliser's headroom all ask it for gain; it limits what it adds.
            int gain = Math.max(0, Math.min(2000, loud)) + boost + makeup;
            if (gain <= 0) { releaseLoudness(); return; }
            if (loudness == null) loudness = new LoudnessEnhancer(SESSION_OUTPUT_MIX);
            loudness.setTargetGain(Math.min(2600, gain));
            loudness.setEnabled(true);
        } catch (Throwable t) {
            MainActivity.bgLog("Loudness not available: " + t.getClass().getSimpleName());
            releaseLoudness();
        }
    }

    private static void releaseEq() { try { if (eq != null) eq.release(); } catch (Throwable ignore) {} eq = null; }
    private static void releaseVirtualizer() { try { if (virtualizer != null) virtualizer.release(); } catch (Throwable ignore) {} virtualizer = null; }
    private static void releaseLoudness() { try { if (loudness != null) loudness.release(); } catch (Throwable ignore) {} loudness = null; }

    private static void releaseAll() {
        releaseEq();
        makeup = 0;
        releaseVirtualizer();
        releaseLoudness();
    }
}
