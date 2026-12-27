import math
import sys
import wave

import numpy as np

RATE = 48000
HOP = 480
FFT_SIZE = 2048
BANDS = 28
HEAD_FRAMES = 300
CONTEXT = 160
LEVEL_SPAN = 14400
FADE = 1920
MATCH_SPAN = 9600
MAX_SHIFT = 480
MAX_LOSS = 0.10
MIN_SECONDS = 30
CANDIDATES = 32
TARGET_LUFS = -20.0
PEAK_LIMIT_DB = -1.5
MAX_BOOST_DB = 9.0


def decibel(power):
    return 10.0 * np.log10(np.maximum(power, 1e-12))


def read_take(path):
    with wave.open(path, 'rb') as source:
        layout = (source.getnchannels(), source.getsampwidth(), source.getframerate(), source.getcomptype())
        if layout != (2, 2, RATE, 'NONE'):
            raise ValueError('Erwartet wird Stereo, PCM16, 48000 Hz.')
        raw = source.readframes(source.getnframes())
    raw = raw[:len(raw) - len(raw) % 4]
    audio = np.frombuffer(raw, dtype='<i2').reshape(-1, 2).astype(np.float64) / 32768.0
    if len(audio) < MIN_SECONDS * RATE:
        raise ValueError('Die Aufnahme ist zu kurz (mindestens 30 Sekunden).')
    if not np.any(audio):
        raise ValueError('Die Aufnahme enthaelt nur Stille.')
    return audio


def standardize(values):
    centered = values - values.mean(axis=0)
    return centered / (centered.std(axis=0) + 1e-9)


def analyse(audio):
    frames = 1 + (len(audio) - FFT_SIZE) // HOP
    edges = np.geomspace(40.0, 16000.0, BANDS + 1) * FFT_SIZE / RATE
    edges = np.unique(np.round(edges).astype(np.int64))
    window = np.hanning(FFT_SIZE)[None, :, None]
    offsets = np.arange(FFT_SIZE)[None, :]
    bands = np.empty((frames, len(edges) - 1))
    for first in range(0, frames, 256):
        last = min(first + 256, frames)
        index = np.arange(first, last)[:, None] * HOP + offsets
        spectrum = np.fft.rfft(audio[index] * window, axis=1)
        power = (np.abs(spectrum) ** 2).sum(axis=2)
        bands[first:last] = np.add.reduceat(power[:, :edges[-1]], edges[:-1], axis=1)
    level = np.log10(bands + max(bands.mean() * 1e-6, 1e-12))
    flux = np.maximum(np.diff(level, axis=0, prepend=level[:1]), 0.0)
    onset = flux.mean(axis=1)
    onset = np.minimum(onset / max(np.percentile(onset, 95), 1e-9), 1.0)
    nearby = np.lib.stride_tricks.sliding_window_view(np.pad(onset, 3, mode='edge'), 7).max(axis=1)
    total = np.concatenate(([0.0], np.cumsum(np.mean(audio ** 2, axis=1))))
    starts = np.arange(frames) * HOP
    ends = np.minimum(starts + LEVEL_SPAN, len(audio))
    loudness_db = decibel((total[ends] - total[starts]) / (ends - starts))
    return standardize(level), standardize(flux), nearby, loudness_db


def diagonal_match(head, tail, length):
    dots = head @ tail.T
    running = np.zeros((len(head) + 1, len(tail) + 1))
    for row in range(len(head)):
        running[row + 1, 1:] = running[row, :-1] + dots[row]
    sums = running[length:, length:] - running[:-length, :-length]
    head_total = np.concatenate(([0.0], np.cumsum((head ** 2).sum(axis=1))))
    tail_total = np.concatenate(([0.0], np.cumsum((tail ** 2).sum(axis=1))))
    head_energy = head_total[length:] - head_total[:-length]
    tail_energy = tail_total[length:] - tail_total[:-length]
    return sums / np.sqrt(np.maximum(np.outer(head_energy, tail_energy), 1e-12))


def align_waveform(audio, head_start, tail_start):
    head = audio[head_start:head_start + MATCH_SPAN]
    tail = audio[tail_start - MAX_SHIFT:tail_start + MATCH_SPAN + MAX_SHIFT]
    dots = sum(np.correlate(tail[:, channel], head[:, channel], 'valid') for channel in range(2))
    total = np.concatenate(([0.0], np.cumsum((tail ** 2).sum(axis=1))))
    energy = (total[MATCH_SPAN:] - total[:-MATCH_SPAN]) * (head ** 2).sum()
    correlation = dots / np.sqrt(np.maximum(energy, 1e-12))
    shifts = np.arange(-MAX_SHIFT, MAX_SHIFT + 1)
    best = int(np.argmax(correlation - 0.01 * np.abs(shifts) * 1000.0 / RATE))
    return tail_start + int(shifts[best]), float(correlation[best])


def find_seam(audio):
    count = len(audio)
    tone, flux, nearby, level = analyse(audio)
    frames = len(level)
    first_tail = math.ceil(count * (1.0 - MAX_LOSS) / HOP)
    heads = np.arange(HEAD_FRAMES + 1)
    tails = np.arange(first_tail, frames - CONTEXT + 1)
    head_part = slice(0, HEAD_FRAMES + CONTEXT)
    tail_part = slice(first_tail, frames)
    rhythm = diagonal_match(flux[head_part], flux[tail_part], CONTEXT)
    tonal = diagonal_match(tone[head_part], tone[tail_part], CONTEXT)
    head_level = level[heads][:, None]
    tail_level = level[tails][None, :]
    difference = np.abs(head_level - tail_level)
    sag = np.maximum(np.median(level) - 4.0 - np.minimum(head_level, tail_level), 0.0)
    busy = np.maximum(nearby[heads][:, None], nearby[tails][None, :])
    lost = count - (tails[None, :] - heads[:, None]) * HOP
    score = 0.6 * rhythm + 0.4 * tonal - 0.03 * difference - 0.03 * sag
    score = score - 0.15 * busy - 0.01 * lost / RATE
    score[lost + MAX_SHIFT > MAX_LOSS * count] = -np.inf
    remaining = score.copy()
    best = None
    for _ in range(CANDIDATES):
        row, column = np.unravel_index(int(np.argmax(remaining)), remaining.shape)
        if not np.isfinite(remaining[row, column]):
            break
        remaining[max(0, row - 4):row + 5, max(0, column - 4):column + 5] = -np.inf
        head_start = int(heads[row]) * HOP
        tail_start, waveform = align_waveform(audio, head_start, int(tails[column]) * HOP)
        value = float(score[row, column]) + 0.5 * waveform
        if best is None or value > best['score']:
            best = {
                'score': value,
                'head': head_start,
                'tail': tail_start,
                'rhythm': float(rhythm[row, column]),
                'tone': float(tonal[row, column]),
                'waveform': waveform,
                'difference': float(difference[row, column]),
                'sag': float(sag[row, column]),
                'onset': float(busy[row, column]),
            }
    if best is None:
        raise ValueError('Keine passende Schleifenstelle gefunden.')
    return best


def build_loop(audio, head_start, tail_start):
    head = audio[head_start:head_start + FADE]
    tail = audio[tail_start:tail_start + FADE]
    energy = math.sqrt(max(float((head ** 2).sum() * (tail ** 2).sum()), 1e-24))
    correlation = float((head * tail).sum()) / energy
    shared = min(max(correlation, 0.0), 1.0)
    angle = (np.arange(FADE) + 0.5) / FADE * math.pi / 2.0
    rising = np.sin(angle)
    falling = np.cos(angle)
    balance = np.sqrt(1.0 + 2.0 * shared * rising * falling)
    seam = tail * (falling / balance)[:, None] + head * (rising / balance)[:, None]
    return np.concatenate((audio[head_start + FADE:tail_start], seam)), correlation


def biquad_power(numerator, denominator, delay):
    top = numerator[0] + numerator[1] * delay + numerator[2] * delay ** 2
    bottom = denominator[0] + denominator[1] * delay + denominator[2] * delay ** 2
    return np.abs(top / bottom) ** 2


def measure_loudness(loop):
    block = 19200
    delay = np.exp(-2j * math.pi * np.fft.rfftfreq(block))
    weight = biquad_power(
        (1.53512485958697, -2.69169618940638, 1.19839281085285),
        (1.0, -1.69065929318241, 0.73248077421585), delay)
    weight = weight * biquad_power(
        (1.0, -2.0, 1.0), (1.0, -1.99004745483398, 0.99007225036621), delay)
    weight[1:-1] *= 2.0
    window = np.hanning(block)
    weight = weight / (block * (window ** 2).sum())
    cyclic = np.concatenate((loop, loop[:block]))
    powers = []
    for start in range(0, len(loop), block // 4):
        spectrum = np.fft.rfft(cyclic[start:start + block] * window[:, None], axis=0)
        powers.append(float((np.abs(spectrum) ** 2 * weight[:, None]).sum()))
    powers = np.array(powers)
    powers = powers[powers > 10.0 ** ((-70.0 + 0.691) / 10.0)]
    if not len(powers):
        raise ValueError('Die Aufnahme ist zu leise fuer eine Lautheitsmessung.')
    powers = powers[powers >= powers.mean() * 0.1]
    return -0.691 + 10.0 * math.log10(float(powers.mean()))


def measure_peak(loop):
    count = len(loop)
    peak = float(np.abs(loop).max())
    for channel in range(2):
        spectrum = np.fft.rfft(loop[:, channel])
        if count % 2 == 0:
            spectrum[-1] *= 0.5
        dense = np.fft.irfft(spectrum, count * 4) * 4.0
        peak = max(peak, float(np.abs(dense).max()))
    return 20.0 * math.log10(max(peak, 1e-6))


def inspect_seam(output):
    steps = np.abs(np.diff(output, axis=0)).max(axis=1)
    usual = max(float(np.percentile(steps, 99.9)), 1.0 / 32768.0)
    around = np.concatenate((output[-FADE - HOP:], output[:HOP]))
    return {
        'wrap': float(np.abs(output[0] - output[-1]).max()) / usual,
        'step': float(np.abs(np.diff(around, axis=0)).max()) / usual,
        'before': float(decibel(np.mean(output[-FADE - LEVEL_SPAN:-FADE] ** 2))),
        'during': float(decibel(np.mean(output[-FADE:] ** 2))),
        'after': float(decibel(np.mean(output[:LEVEL_SPAN] ** 2))),
    }


def process(source_path, target_path):
    audio = read_take(source_path)
    seam = find_seam(audio)
    loop, fade_correlation = build_loop(audio, seam['head'], seam['tail'])
    loudness = measure_loudness(loop)
    peak = measure_peak(loop)
    wanted = min(TARGET_LUFS - loudness, MAX_BOOST_DB)
    allowed = PEAK_LIMIT_DB - peak
    gain = min(wanted, allowed)
    scaled = np.rint(loop * 10.0 ** (gain / 20.0) * 32768.0)
    pcm = np.clip(scaled, -32768, 32767).astype('<i2')
    check = inspect_seam(pcm.astype(np.float64) / 32768.0)
    reasons = []
    if seam['rhythm'] < 0.45:
        reasons.append('rhythm')
    if seam['difference'] > 3.0:
        reasons.append('level')
    if seam['sag'] > 0.0:
        reasons.append('fade')
    if seam['onset'] > 0.8:
        reasons.append('onset')
    if check['step'] > 1.5:
        reasons.append('step')
    if abs(loudness + gain - TARGET_LUFS) > 1.0:
        reasons.append('loudness')
    with open(target_path, 'xb') as target:
        target.write(pcm.tobytes())
    metrics = (
        ('format', 's16le_stereo_48000'),
        ('input_frames', len(audio)),
        ('output_frames', len(pcm)),
        ('output_seconds', f'{len(pcm) / RATE:.4f}'),
        ('preserved_percent', f'{100.0 * len(pcm) / len(audio):.2f}'),
        ('head_start_frame', seam['head']),
        ('tail_start_frame', seam['tail']),
        ('crossfade_ms', f'{1000.0 * FADE / RATE:.1f}'),
        ('rhythm_match', f'{seam["rhythm"]:.3f}'),
        ('tone_match', f'{seam["tone"]:.3f}'),
        ('waveform_match', f'{seam["waveform"]:.3f}'),
        ('crossfade_correlation', f'{fade_correlation:.3f}'),
        ('onset_in_crossfade', f'{seam["onset"]:.3f}'),
        ('level_difference_db', f'{seam["difference"]:.2f}'),
        ('fade_sag_db', f'{seam["sag"]:.2f}'),
        ('rms_before_seam_db', f'{check["before"]:.2f}'),
        ('rms_in_seam_db', f'{check["during"]:.2f}'),
        ('rms_after_seam_db', f'{check["after"]:.2f}'),
        ('wrap_step_ratio', f'{check["wrap"]:.3f}'),
        ('seam_step_ratio', f'{check["step"]:.3f}'),
        ('source_full_scale_samples', int(np.count_nonzero(np.abs(audio) >= 32767.0 / 32768.0))),
        ('loudness_in_lufs_approx', f'{loudness:.2f}'),
        ('loudness_out_lufs_approx', f'{loudness + gain:.2f}'),
        ('peak_in_dbtp_approx', f'{peak:.2f}'),
        ('peak_out_dbtp_approx', f'{peak + gain:.2f}'),
        ('gain_db', f'{gain:.2f}'),
        ('gain_limited_by_peak', 'yes' if allowed < wanted else 'no'),
        ('status', 'review:' + ','.join(reasons) if reasons else 'metrics_ok'),
    )
    for name, value in metrics:
        print(f'{name}={value}')
    return 3 if reasons else 0


def main(arguments):
    if len(arguments) != 3 or not arguments[2].lower().endswith('.pcm'):
        print('Aufruf: python Loop.py eingabe.wav ausgabe.pcm', file=sys.stderr)
        return 2
    try:
        return process(arguments[1], arguments[2])
    except FileExistsError:
        print('Fehler: Die Zieldatei existiert bereits.', file=sys.stderr)
    except (OSError, EOFError, ValueError, wave.Error) as error:
        print(f'Fehler: {error}', file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv))
