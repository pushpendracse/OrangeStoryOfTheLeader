import React, { useState, useEffect, useRef } from 'react';
import NewsRoom from './components/NewsRoom';
import ControlPanel from './components/ControlPanel';

const App = () => {
    const [news, setNews] = useState({
        heading: "",
        content: "",
        mediaList: [],
        outroImage: null,
    });
    const [audioEnabled, setAudioEnabled] = useState(false);
    const [liveSpeed, setLiveSpeed] = useState(50);

    const [isRecordingMode, setIsRecordingMode] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    const [micEnabled, setMicEnabled] = useState(false);
    const [systemAudioEnabled, setSystemAudioEnabled] = useState(true);
    const [recordingStatus, setRecordingStatus] = useState("");

    const [showControls, setShowControls] = useState(true);
    const [controlsTimeout, setControlsTimeout] = useState(null);
    const [theme, setTheme] = useState('dark');

    const mediaRecorderRef = useRef(null);
    const audioContextRef = useRef(null);
    const chunksRef = useRef([]);
    const newsRoomRef = useRef(null);
    const animationFrameRef = useRef(null);

    const [draftNews, setDraftNews] = useState({
        heading: "",
        content: "",
        mediaList: [],
        outroImage: null
    });

    const resetControlsTimeout = () => {
        setShowControls(true);
        if (controlsTimeout) clearTimeout(controlsTimeout);
        if (isRecordingMode) {
            const timeout = setTimeout(() => setShowControls(false), 3000);
            setControlsTimeout(timeout);
        }
    };

    useEffect(() => {
        if (isRecordingMode) resetControlsTimeout();
        else {
            setShowControls(true);
            if (controlsTimeout) clearTimeout(controlsTimeout);
        }
        return () => controlsTimeout && clearTimeout(controlsTimeout);
    }, [isRecordingMode]);

    const handleMouseMove = () => isRecordingMode && resetControlsTimeout();

    // SYNCED BROADCAST: Triggers the full recording flow
    const handleBroadcast = () => startRecording();

    // ===============================================
    // MASTER 4K RECORDING ENGINE (STABLE SYNC)
    // ===============================================
    const startRecording = async () => {
        try {
            setNews({ heading: "", content: "", mediaList: [], outroImage: null });
            setIsRecordingMode(true);
            setRecordingStatus("AWAITING SHARE...");

            const displayStream = await navigator.mediaDevices.getDisplayMedia({
                video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 60 } },
                audio: systemAudioEnabled,
                preferCurrentTab: true
            });

            const canvas = document.createElement('canvas');
            canvas.width = 1080;
            canvas.height = 1920;
            const ctx = canvas.getContext('2d', { alpha: false });
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';

            const video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.srcObject = displayStream;

            await new Promise((resolve) => {
                const onReady = () => video.play().then(resolve);
                if (video.readyState >= 2) onReady();
                else video.onloadeddata = onReady;
            });

            const drawFrame = () => {
                if (!video || video.paused || video.ended) return;
                const newsRoomEl = document.getElementById('newsroom-container');
                const rect = newsRoomEl?.getBoundingClientRect();

                if (rect && video.videoWidth > 0) {
                    const scaleX = video.videoWidth / window.innerWidth;
                    const scaleY = video.videoHeight / window.innerHeight;
                    ctx.drawImage(video, rect.left * scaleX, rect.top * scaleY, rect.width * scaleX, rect.height * scaleY, 0, 0, canvas.width, canvas.height);
                }
                animationFrameRef.current = requestAnimationFrame(drawFrame);
            };
            drawFrame();

            const canvasStream = canvas.captureStream(60);
            let finalStream = canvasStream;

            // Audio Mixing Logic
            const systemAudio = displayStream.getAudioTracks();
            if (micEnabled || (systemAudioEnabled && systemAudio.length > 0)) {
                const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
                const dest = audioCtx.createMediaStreamDestination();

                if (systemAudio.length > 0) {
                    const sysSource = audioCtx.createMediaStreamSource(new MediaStream([systemAudio[0]]));
                    sysSource.connect(dest);
                }

                if (micEnabled) {
                    try {
                        const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
                        const micSource = audioCtx.createMediaStreamSource(mic);
                        micSource.connect(dest);
                    } catch (e) { console.warn("Mic Permission Denied"); }
                }

                finalStream = new MediaStream([...canvasStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
                audioContextRef.current = audioCtx;
            }

            let options = { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 60000000 };
            if (!MediaRecorder.isTypeSupported(options.mimeType)) {
                options.mimeType = 'video/webm;codecs=h264';
                if (!MediaRecorder.isTypeSupported(options.mimeType)) options = { videoBitsPerSecond: 60000000 };
            }

            const recorder = new MediaRecorder(finalStream, options);
            chunksRef.current = [];
            recorder.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);

            recorder.onstop = () => {
                if (chunksRef.current.length > 0) {
                    const blob = new Blob(chunksRef.current, { type: 'video/webm' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `STORY_REEL_${Date.now()}.webm`;
                    a.click();
                    setTimeout(() => window.URL.revokeObjectURL(url), 100);
                }
                setIsRecording(false);
                setIsRecordingMode(false);
                setRecordingStatus("");
                displayStream.getTracks().forEach(t => t.stop());
                canvasStream.getTracks().forEach(t => t.stop());
                if (audioContextRef.current) audioContextRef.current.close();
                if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
            };

            recorder.start(1000);
            mediaRecorderRef.current = recorder;
            setIsRecording(true);
            setNews(draftNews);
            setRecordingStatus("LIVE • RECORDING");

            displayStream.getVideoTracks()[0].onended = () => {
                if (recorder.state !== 'inactive') recorder.stop();
            };

        } catch (err) {
            console.error("Recording Error:", err);
            setIsRecordingMode(false);
            setRecordingStatus("");
            alert("Studio Alert: " + (err.name === 'NotAllowedError' ? "Permission Required to Start." : err.message));
        }
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
            mediaRecorderRef.current.stop();
        }
    };

    return (
        <div className={`w-full h-screen bg-neutral-900 flex overflow-hidden relative ${isRecordingMode && !showControls ? 'cursor-none' : ''}`} onMouseMove={handleMouseMove} onTouchStart={handleMouseMove}>

            <div className={`transition-all duration-700 ease-in-out flex justify-center items-center ${isRecordingMode ? 'w-full h-full absolute inset-0 z-[100] bg-black' : 'flex-1'}`}>

                <NewsRoom
                    ref={newsRoomRef}
                    newsData={news}
                    audioEnabled={audioEnabled}
                    highlightSpeed={liveSpeed}
                    theme={theme}
                    isRecording={isRecordingMode}
                    onRecordingComplete={stopRecording}
                />

                {isRecordingMode && (
                    <>
                        <div className={`absolute top-20 right-4 z-[120] flex items-center gap-3 bg-black/80 backdrop-blur-xl px-5 py-2.5 rounded-2xl border border-red-500/30 shadow-2xl transition-all duration-500 ${recordingStatus ? 'opacity-100' : 'opacity-0'}`}>
                            {isRecording && <span className="w-2.5 h-2.5 bg-red-600 rounded-full animate-pulse shadow-[0_0_10px_rgba(220,38,38,0.8)]"></span>}
                            <span className="text-[10px] text-white font-black uppercase tracking-widest">{recordingStatus}</span>
                        </div>

                        <div className={`absolute top-4 left-4 z-[120] flex gap-2 transition-all duration-500 ${showControls ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-10 pointer-events-none'}`}>
                            {isRecording ? (
                                <button
                                    onClick={stopRecording}
                                    className="bg-red-600 hover:bg-red-700 text-white px-8 py-3.5 rounded-2xl shadow-2xl border border-red-400 active:scale-95 transition-all text-[12px] font-black uppercase tracking-widest"
                                >
                                    ⏹ STOP & SAVE
                                </button>
                            ) : (
                                <button
                                    onClick={() => setIsRecordingMode(false)}
                                    className="bg-gray-800/80 hover:bg-gray-700 text-white px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border border-gray-600"
                                >
                                    Exit Studio
                                </button>
                            )}
                        </div>
                    </>
                )}
            </div>

            <div className={`transition-all duration-500 ${isRecordingMode ? 'opacity-0 translate-x-10 pointer-events-none w-0' : 'opacity-100 translate-x-0 w-80'}`}>
                <ControlPanel
                    draftNews={draftNews}
                    setDraftNews={setDraftNews}
                    onBroadcast={handleBroadcast}
                    audioEnabled={audioEnabled}
                    onAudioToggle={() => setAudioEnabled(!audioEnabled)}
                    typingSpeed={liveSpeed}
                    onSpeedChange={setLiveSpeed}
                    theme={theme}
                    onToggleTheme={() => setTheme(prev => prev === 'dark' ? 'light' : 'dark')}
                    startRecording={startRecording}
                    micEnabled={micEnabled}
                    setMicEnabled={setMicEnabled}
                    systemAudioEnabled={systemAudioEnabled}
                    setSystemAudioEnabled={setSystemAudioEnabled}
                    recordingStatus={recordingStatus}
                />
            </div>
        </div>
    );
};

export default App;
