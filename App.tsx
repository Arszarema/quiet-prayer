/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { Heart, Stars, Moon, ScrollText, Download, Volume2, VolumeX, Loader2, Share2, Check, Music, Music2, Mic, Square, Play, Trash2, MicOff, Film, Edit3, X, Save, Pause, Upload, SkipBack, SkipForward, ListMusic, Plus, Printer } from 'lucide-react';
import hijabAvatar from './assets/images/hijab_avatar_back_1797956263640.jpg';

const DEFAULT_MUSIC_URLS = [
  '/nasheed.mp3'
];


const MUSIC_DB_NAME = 'quiet-prayer-media';
const MUSIC_DB_VERSION = 2;
const LEGACY_MUSIC_STORE = 'custom-music';
const LEGACY_MUSIC_KEY = 'background-track';
const PLAYLIST_STORE_NAME = 'playlist-tracks';

interface StoredTrack {
  id: string;
  name: string;
  blob: Blob;
  addedAt: number;
}

interface PlaylistTrack {
  id: string;
  name: string;
  url: string;
  addedAt: number;
}

const openMusicDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(MUSIC_DB_NAME, MUSIC_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PLAYLIST_STORE_NAME)) {
        db.createObjectStore(PLAYLIST_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

const loadStoredPlaylist = async (): Promise<StoredTrack[]> => {
  const db = await openMusicDB();
  const tracks = await new Promise<StoredTrack[]>((resolve, reject) => {
    const tx = db.transaction(PLAYLIST_STORE_NAME, 'readonly');
    const request = tx.objectStore(PLAYLIST_STORE_NAME).getAll();
    request.onsuccess = () => resolve(((request.result as StoredTrack[]) || []).sort((a, b) => a.addedAt - b.addedAt));
    request.onerror = () => reject(request.error);
  });

  // Migrate a single previously uploaded song from v1 store if present
  if (tracks.length === 0 && db.objectStoreNames.contains(LEGACY_MUSIC_STORE)) {
    try {
      const legacy = await new Promise<{ name: string; blob: Blob } | null>((resolve, reject) => {
        const tx = db.transaction(LEGACY_MUSIC_STORE, 'readonly');
        const req = tx.objectStore(LEGACY_MUSIC_STORE).get(LEGACY_MUSIC_KEY);
        req.onsuccess = () => resolve((req.result as { name: string; blob: Blob }) || null);
        req.onerror = () => reject(req.error);
      });
      if (legacy?.blob) {
        const migrated: StoredTrack = {
          id: `track-${Date.now()}`,
          name: legacy.name,
          blob: legacy.blob,
          addedAt: Date.now()
        };
        await savePlaylistTracks([migrated]);
        await new Promise<void>((resolve) => {
          const tx = db.transaction(LEGACY_MUSIC_STORE, 'readwrite');
          tx.objectStore(LEGACY_MUSIC_STORE).delete(LEGACY_MUSIC_KEY);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        });
        return [migrated];
      }
    } catch {
      // Ignore legacy migration errors
    }
  }

  return tracks;
};

const savePlaylistTracks = async (tracks: StoredTrack[]): Promise<void> => {
  const db = await openMusicDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLIST_STORE_NAME, 'readwrite');
    const store = tx.objectStore(PLAYLIST_STORE_NAME);
    tracks.forEach(track => store.put(track));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

const deletePlaylistTrackById = async (id: string): Promise<void> => {
  const db = await openMusicDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLIST_STORE_NAME, 'readwrite');
    tx.objectStore(PLAYLIST_STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

interface VoiceNote {
  id: string;
  url: string;
  timestamp: number;
  waveform: number[];
}

const generateWaveform = (seed: string) => {
  const bars = 25;
  const waveform = [];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = seed.charCodeAt(i) + ((hash << 5) - hash);
  }
  for (let i = 0; i < bars; i++) {
    const val = Math.abs((Math.sin(hash + i) * 60) + 40);
    waveform.push(Math.max(15, val));
  }
  return waveform;
};

const WaveformVisualizer = ({ waveform, progress, isPlaying, isVideoMode }: { waveform: number[], progress: number, isPlaying: boolean, isVideoMode: boolean }) => {
  return (
    <div className="flex items-center gap-[2px] h-6 px-2">
      {waveform.map((height, i) => {
        const barProgress = (i / waveform.length) * 100;
        const isActive = barProgress <= progress;
        return (
          <motion.div 
            key={i}
            animate={isPlaying && isActive ? { height: [height * 0.8, height * 1.2, height * 0.9] } : { height }}
            transition={isPlaying && isActive ? { duration: 0.5 + (i % 3) * 0.1, repeat: Infinity, ease: "easeInOut" } : { duration: 0.3 }}
            className={`w-[3px] rounded-full transition-colors duration-300 ${
              isActive 
                ? 'bg-natural-accent' 
                : isVideoMode ? 'bg-white/20' : 'bg-natural-muted/20'
            }`}
            style={{ height: `${height}%` }}
          />
        );
      })}
    </div>
  );
};

const VoiceNoteItem = ({ note, isVideoMode, onDelete }: { note: VoiceNote, isVideoMode: boolean, onDelete: (id: string) => void }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play();
    }
  };

  const cycleSpeed = () => {
    const speeds = [1, 1.5, 2, 0.5];
    const nextIndex = (speeds.indexOf(speed) + 1) % speeds.length;
    const nextSpeed = speeds[nextIndex];
    setSpeed(nextSpeed);
    if (audioRef.current) audioRef.current.playbackRate = nextSpeed;
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 20 }}
      whileHover={{ x: 4, backgroundColor: isVideoMode ? 'rgba(255,255,255,0.05)' : 'rgba(248, 245, 240, 0.8)' }}
      className={`flex items-center gap-3 p-3 rounded-xl border group transition-all duration-300 ${isVideoMode ? 'bg-white/5 border-white/10' : 'bg-white/50 border-natural-border/50'}`}
    >
      <button 
        onClick={togglePlay}
        className="w-8 h-8 rounded-full bg-natural-bg flex items-center justify-center text-natural-accent hover:bg-natural-accent hover:text-white transition-all shadow-sm"
      >
        {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 fill-current" />}
      </button>

      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div className="flex items-center justify-between">
          <div className={`text-[10px] font-bold truncate transition-colors duration-1000 ${isVideoMode ? 'text-white' : 'text-natural-dark'}`}>
            Запись #{note.id.slice(-4)}
          </div>
          <div className={`text-[8px] transition-colors duration-1000 ${isVideoMode ? 'text-white/40' : 'text-natural-muted'}`}>
            {new Date(note.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
        
        <WaveformVisualizer 
          waveform={note.waveform} 
          progress={progress} 
          isPlaying={isPlaying} 
          isVideoMode={isVideoMode} 
        />
      </div>

      <div className="flex items-center gap-1">
        <button
          onClick={cycleSpeed}
          className="text-[9px] font-mono font-bold bg-natural-bg px-1.5 py-0.5 rounded border border-natural-border text-natural-muted hover:text-natural-accent transition-colors"
        >
          {speed}x
        </button>

        <button 
          type="button"
          onClick={() => onDelete(note.id)}
          title="Удалить запись"
          aria-label="Удалить запись"
          className="p-1.5 rounded-lg text-natural-muted/70 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <audio 
        ref={audioRef}
        src={note.url} 
        className="hidden" 
        onTimeUpdate={(e) => {
          const audio = e.currentTarget;
          if (audio.duration) {
            setProgress((audio.currentTime / audio.duration) * 100);
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setProgress(0);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />
    </motion.div>
  );
};

const REFLECTION_TEXT = `
<p>Иногда я сижу в тишине и думаю о родителях… и внутри становится так тяжело, что словами трудно передать.</p>
<p>Я вспоминаю их руки — такие тёплые, такие заботливые. Их голос, который раньше мог казаться строгим или слишком настойчивым, теперь звучит в памяти как самая мягкая и безопасная мелодия в мире. Тогда я не всегда слушала. Спорила, торопилась, думала, что знаю лучше… А теперь понимаю, что каждое их слово было не ограничением, а защитой.</p>
<p>Сколько раз они молча переживали за меня, даже когда я этого не замечала. Сколько раз делали добро, не ожидая ничего взамен. Их любовь была тихой, постоянной, настоящей — такой, которую начинаешь по-настоящему ценить только тогда, когда расстояние или время становятся между вами.</p>
<p>И теперь приходит сожаление… не громкое, а глубокое, тихое, как боль внутри. О том, что не обняла лишний раз. Не сказала «спасибо» так, как они этого заслуживали. Не остановилась, когда они просили просто быть рядом.</p>
<p>Я понимаю, что родительская любовь — это милость от Всевышнего, которую не всегда ценишь вовремя. И за это сердце просит прощения… у них, и у Аллаха.</p>
`;

const DUA_TEXT = `
<h2>Молитва сердца за родителей</h2>
<p>О Аллах, Владыка миров и Источник всякого блага!</p>
<p>Я возношу к Тебе молитву за самых дорогих мне людей — моих родителей. Молю Тебя, окутай Своей безграничной лаской те руки, что согревали меня, и те голоса, что были для меня самой безопасной мелодией на свете.</p>
<p><strong>О прощении и милости:</strong></p>
<p>Прости им каждое мгновение их усталости, когда они жертвовали собой ради моего спокойствия. Прости им их тайные тревоги и слезы, которые я не всегда замечала. Омой их души прохладой Своего прощения и очисти их от всяких ошибок, как очищается белая одежда от грязи.</p>
<p><strong>О вечном покое:</strong></p>
<p>Освети их могилы светом Своего довольства. Сделай их местом тишины и блаженства, расширь их границы и наполни ароматами Рая. Пусть их ожидание встречи с Тобой будет спокойным и радостным.</p>
<p><strong>О благодарности и воздаянии:</strong></p>
<p>О Аллах, если они были добры ко мне — вознагради их многократно в обоих мирах. А если я когда-то была причиной их печали или боли — молю Тебя, замени эти мгновения на высшие степени в Раю. Даруй им Джаннат аль-Фирдаус без расчёта и мучений, в тени Твоего Трона.</p>
<p>Пусть моя любовь к ним и эта маленькая дуа станут для них садакой джария — светом, который будет достигать их душ и радовать их в вечности до того дня, пока мы не встретимся вновь.</p>
<p><em>Амин.</em></p>
`;

type Tab = 'reflection' | 'dua';

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('reflection');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [mouthHeight, setMouthHeight] = useState(0); // 0 to 1 for lip sync
  const [showCopyFeedback, setShowCopyFeedback] = useState(false);
  const [showSaveFeedback, setShowSaveFeedback] = useState(false);
  const [showPrintHint, setShowPrintHint] = useState(false);
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const [musicVolume, setMusicVolume] = useState(0.2);
  const [playlist, setPlaylist] = useState<PlaylistTrack[]>([]);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaylistOpen, setIsPlaylistOpen] = useState(false);
  const [musicUploadError, setMusicUploadError] = useState<string | null>(null);
  const [isVideoMode, setIsVideoMode] = useState(false);
  const [isVideoError, setIsVideoError] = useState(false);
  const [videoVolume, setVideoVolume] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(true);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const [editableReflection, setEditableReflection] = useState(REFLECTION_TEXT);
  const [editableDua, setEditableDua] = useState(DUA_TEXT);
  const [tempText, setTempText] = useState("");

  const quillModules = {
    toolbar: [
      ['bold', 'italic', 'underline'],
      [{ 'list': 'ordered'}, { 'list': 'bullet' }],
      ['clean']
    ],
  };

  const quillFormats = [
    'bold', 'italic', 'underline',
    'list', 'bullet',
  ];
  const [isRecording, setIsRecording] = useState(false);
  const [voiceNotes, setVoiceNotes] = useState<VoiceNote[]>([]);
  const [recordingTime, setRecordingTime] = useState(0);

  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const bgMusicRef = useRef<HTMLAudioElement | null>(null);
  const playlistRef = useRef<PlaylistTrack[]>([]);
  const currentTrackIdRef = useRef<string | null>(null);
  const musicVolumeRef = useRef(musicVolume);
  const songInputRef = useRef<HTMLInputElement | null>(null);
  const fadeIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isCustomSongRef = useRef(false);
  const musicErrorHandlerRef = useRef<(() => void) | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);

  // Load voice notes and custom text from local storage on mount
  useEffect(() => {
    const savedNotes = localStorage.getItem('voice-notes');
    if (savedNotes) {
      try {
        setVoiceNotes(JSON.parse(savedNotes));
      } catch (e) {
        console.error("Failed to load voice notes", e);
      }
    }

    const savedReflection = localStorage.getItem('custom-reflection');
    if (savedReflection) setEditableReflection(savedReflection);

    const savedDua = localStorage.getItem('custom-dua');
    if (savedDua) setEditableDua(savedDua);
  }, []);

  // Save voice notes to local storage when they change
  useEffect(() => {
    localStorage.setItem('voice-notes', JSON.stringify(voiceNotes));
  }, [voiceNotes]);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          sampleRate: 44100,
          channelCount: 1
        } 
      });
      
      const mediaRecorder = new MediaRecorder(stream, {
        audioBitsPerSecond: 128000 // Higher bitrate for better clarity
      });
      
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm;codecs=opus' });
        const audioUrl = URL.createObjectURL(audioBlob);
        const noteId = Date.now().toString();
        
        const newNote: VoiceNote = {
          id: noteId,
          url: audioUrl,
          timestamp: Date.now(),
          waveform: generateWaveform(noteId)
        };
        
        setVoiceNotes(prev => [newNote, ...prev]);
        setRecordingTime(0);
        
        stream.getTracks().forEach(track => track.stop());
      };

      mediaRecorder.start();
      setIsRecording(true);
      
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);

    } catch (err) {
      console.error("Failed to start recording:", err);
      alert("Не удалось получить доступ к микрофону");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
  };

  const deleteVoiceNote = (id: string) => {
    setVoiceNotes(prev => {
      const target = prev.find(note => note.id === id);
      if (target?.url?.startsWith('blob:')) {
        URL.revokeObjectURL(target.url);
      }
      return prev.filter(note => note.id !== id);
    });
  };

  const clearAllVoiceNotes = () => {
    setVoiceNotes(prev => {
      prev.forEach(note => {
        if (note.url?.startsWith('blob:')) {
          URL.revokeObjectURL(note.url);
        }
      });
      return [];
    });
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const clearFadeInterval = () => {
    if (fadeIntervalRef.current) {
      clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
  };

  useEffect(() => {
    playlistRef.current = playlist;
  }, [playlist]);

  useEffect(() => {
    currentTrackIdRef.current = currentTrackId;
  }, [currentTrackId]);

  useEffect(() => {
    musicVolumeRef.current = musicVolume;
  }, [musicVolume]);

  const stopCurrentBgMusic = () => {
    clearFadeInterval();
    if (bgMusicRef.current) {
      bgMusicRef.current.onended = null;
      if (musicErrorHandlerRef.current) {
        bgMusicRef.current.removeEventListener('error', musicErrorHandlerRef.current);
      }
      bgMusicRef.current.pause();
    }
  };

  const attachPlaylistTrack = (track: PlaylistTrack, autoPlay: boolean) => {
    stopCurrentBgMusic();
    isCustomSongRef.current = true;
    currentTrackIdRef.current = track.id;
    setCurrentTrackId(track.id);

    const audio = new Audio(track.url);
    audio.volume = musicVolumeRef.current;
    audio.loop = false;
    audio.onended = () => {
      const list = playlistRef.current;
      if (list.length === 0) {
        setIsMusicPlaying(false);
        return;
      }
      const idx = list.findIndex(item => item.id === track.id);
      const nextTrack = list[(idx + 1) % list.length];
      attachPlaylistTrack(nextTrack, true);
    };

    bgMusicRef.current = audio;

    if (autoPlay) {
      audio.play().then(() => {
        setIsMusicPlaying(true);
      }).catch(err => {
        console.warn("Could not play track:", err);
        setIsMusicPlaying(false);
              const startOnTouch = () => {
        audio.play().then(() => setIsMusicPlaying(true)).catch(() => {});
        document.removeEventListener('touchstart', startOnTouch);
        document.removeEventListener('click', startOnTouch);
      };
      document.addEventListener('touchstart', startOnTouch);
      document.addEventListener('click', startOnTouch);
      
      });
    } else {
      setIsMusicPlaying(false);
    }
  };

  const initDefaultMusic = (startIndex = 0) => {
    let currentUrlIndex = startIndex;

    const handleError = () => {
      if (isCustomSongRef.current) return;
      console.warn(`Failed to load audio: ${DEFAULT_MUSIC_URLS[currentUrlIndex]}`);
      currentUrlIndex++;
      if (currentUrlIndex < DEFAULT_MUSIC_URLS.length) {
        attachDefaultAudio(DEFAULT_MUSIC_URLS[currentUrlIndex]);
      } else {
        console.error("All audio sources failed.");
      }
    };

    musicErrorHandlerRef.current = handleError;

    const attachDefaultAudio = (url: string) => {
      stopCurrentBgMusic();
      const audio = new Audio(url);
      audio.loop = true;
      audio.volume = musicVolumeRef.current;
      audio.addEventListener('error', handleError);
      bgMusicRef.current = audio;
    };

    isCustomSongRef.current = false;
    currentTrackIdRef.current = null;
    setCurrentTrackId(null);
    attachDefaultAudio(DEFAULT_MUSIC_URLS[currentUrlIndex]);
          const tryAutoPlay = () => {
        if (bgMusicRef.current && bgMusicRef.current.paused) {
          bgMusicRef.current.play()
            .then(() => setIsMusicPlaying(true))
            .catch(() => {});
        }
      };

      tryAutoPlay();
      const unlockAudio = () => {
        tryAutoPlay();
        document.removeEventListener('touchstart', unlockAudio);
        document.removeEventListener('click', unlockAudio);
      };
      document.addEventListener('touchstart', unlockAudio);
      document.addEventListener('click', unlockAudio);
      
  };

  // Initialize background music (restore saved playlist from IndexedDB if present)
  useEffect(() => {
    let cancelled = false;

    const setupMusic = async () => {
      try {
        const storedTracks = await loadStoredPlaylist();
        if (!cancelled && storedTracks.length > 0) {
          const loadedTracks: PlaylistTrack[] = storedTracks.map(item => ({
            id: item.id,
            name: item.name,
            url: URL.createObjectURL(item.blob),
            addedAt: item.addedAt,
          }));
          playlistRef.current = loadedTracks;
          setPlaylist(loadedTracks);
          attachPlaylistTrack(loadedTracks[0], false);
          return;
        }
      } catch (err) {
        console.warn("Could not restore playlist from storage:", err);
      }

      if (!cancelled) {
        initDefaultMusic(0);
      }
    };

    setupMusic();

    return () => {
      cancelled = true;
      stopCurrentBgMusic();
      bgMusicRef.current = null;
      playlistRef.current.forEach(track => {
        if (track.url.startsWith('blob:')) {
          URL.revokeObjectURL(track.url);
        }
      });
    };
  }, []); // Only on mount

  const handleSongUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    const files: File[] = fileList ? Array.from(fileList) : [];
    event.target.value = '';
    if (files.length === 0) return;

    const validFiles = files.filter(
      file => file.type.startsWith('audio/') || /\.(mp3|m4a|wav|ogg|aac|flac|opus|webm)$/i.test(file.name)
    );

    if (validFiles.length === 0) {
      setMusicUploadError('Выберите аудиофайлы');
      setTimeout(() => setMusicUploadError(null), 3000);
      return;
    }

    if (validFiles.length < files.length) {
      setMusicUploadError('Некоторые файлы пропущены (нужно аудио)');
      setTimeout(() => setMusicUploadError(null), 3500);
    } else {
      setMusicUploadError(null);
    }

    const baseTime = Date.now();
    const toStore: StoredTrack[] = validFiles.map((file, idx) => ({
      id: `track-${baseTime}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name.replace(/\.[^/.]+$/, ''),
      blob: file,
      addedAt: baseTime + idx,
    }));

    const newTracks: PlaylistTrack[] = toStore.map(item => ({
      id: item.id,
      name: item.name,
      url: URL.createObjectURL(item.blob),
      addedAt: item.addedAt,
    }));

    const nextPlaylist = [...playlistRef.current, ...newTracks];
    playlistRef.current = nextPlaylist;
    setPlaylist(nextPlaylist);
    setIsPlaylistOpen(true);

    // If nothing custom was selected yet, immediately start playing the first uploaded song
    if (!currentTrackIdRef.current) {
      attachPlaylistTrack(newTracks[0], true);
    }

    try {
      await savePlaylistTracks(toStore);
    } catch (err) {
      console.warn("Could not persist uploaded songs:", err);
      setMusicUploadError('Не удалось сохранить в память браузера');
      setTimeout(() => setMusicUploadError(null), 3500);
    }
  };

  const playNextTrack = () => {
    const list = playlistRef.current;
    if (list.length === 0) return;
    const idx = list.findIndex(item => item.id === currentTrackIdRef.current);
    const nextTrack = list[(idx + 1) % list.length];
    attachPlaylistTrack(nextTrack, true);
  };

  const playPrevTrack = () => {
    const list = playlistRef.current;
    if (list.length === 0) return;
    const idx = list.findIndex(item => item.id === currentTrackIdRef.current);
    const prevTrack = list[(idx - 1 + list.length) % list.length];
    attachPlaylistTrack(prevTrack, true);
  };

  const handleSelectTrack = (track: PlaylistTrack) => {
    if (currentTrackIdRef.current === track.id) {
      toggleMusic();
    } else {
      attachPlaylistTrack(track, true);
    }
  };

  const removePlaylistTrack = async (id: string) => {
    const currentList = playlistRef.current;
    const idx = currentList.findIndex(item => item.id === id);
    if (idx === -1) return;

    const target = currentList[idx];
    const nextList = currentList.filter(item => item.id !== id);
    playlistRef.current = nextList;
    setPlaylist(nextList);

    if (currentTrackIdRef.current === id) {
      if (nextList.length > 0) {
        const nextTrack = nextList[idx % nextList.length];
        attachPlaylistTrack(nextTrack, isMusicPlaying);
      } else {
        setIsMusicPlaying(false);
        initDefaultMusic(0);
      }
    }

    if (target.url.startsWith('blob:')) {
      URL.revokeObjectURL(target.url);
    }

    try {
      await deletePlaylistTrackById(id);
    } catch (err) {
      console.warn("Could not delete track from storage:", err);
    }
  };

  // Handle video time updates
  useEffect(() => {
    const video = bgVideoRef.current;
    if (!video) return;

    const onTimeUpdate = () => {
      setVideoProgress((video.currentTime / video.duration) * 100);
    };

    const onLoadedMetadata = () => {
      setVideoDuration(video.duration);
    };

    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('loadedmetadata', onLoadedMetadata);

    return () => {
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
    };
  }, [isVideoMode]);

  // Sync volume
  useEffect(() => {
    if (bgMusicRef.current) {
      bgMusicRef.current.volume = musicVolume;
    }
  }, [musicVolume]);

  useEffect(() => {
    if (bgVideoRef.current) {
      bgVideoRef.current.volume = videoVolume;
      bgVideoRef.current.muted = videoVolume === 0;
    }
  }, [videoVolume]);

  const toggleMusic = () => {
    if (bgMusicRef.current) {
      clearFadeInterval();
      if (isMusicPlaying) {
        // Fade out
        fadeIntervalRef.current = setInterval(() => {
          if (bgMusicRef.current && bgMusicRef.current.volume > 0.02) {
            bgMusicRef.current.volume = Math.max(0, bgMusicRef.current.volume - 0.02);
          } else {
            clearFadeInterval();
            if (bgMusicRef.current) {
              bgMusicRef.current.pause();
              bgMusicRef.current.volume = musicVolume;
            }
            setIsMusicPlaying(false);
          }
        }, 50);
      } else {
        bgMusicRef.current.volume = 0;
        bgMusicRef.current.play().then(() => {
          setIsMusicPlaying(true);
          // Fade in
          fadeIntervalRef.current = setInterval(() => {
            if (bgMusicRef.current && bgMusicRef.current.volume < musicVolume) {
              bgMusicRef.current.volume = Math.min(musicVolume, bgMusicRef.current.volume + 0.02);
            } else {
              clearFadeInterval();
              if (bgMusicRef.current) bgMusicRef.current.volume = musicVolume;
            }
          }, 50);
        }).catch(err => {
          console.error("Music fail:", err);
        });
      }
    }
  };

  const stopAudio = () => {
    if (audioSourceRef.current) {
      audioSourceRef.current.stop();
      audioSourceRef.current = null;
    }
    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    setMouthHeight(0);
    setIsPlaying(false);
  };

  const startEditing = () => {
    setTempText(activeTab === 'reflection' ? editableReflection : editableDua);
    setIsEditing(true);
  };

  const saveEdit = () => {
    if (activeTab === 'reflection') {
      setEditableReflection(tempText);
      localStorage.setItem('custom-reflection', tempText);
    } else {
      setEditableDua(tempText);
      localStorage.setItem('custom-dua', tempText);
    }
    setIsEditing(false);
  };

  const cancelEdit = () => {
    setIsEditing(false);
  };

  const playTTS = async () => {
    if (isPlaying) {
      stopAudio();
      return;
    }

    try {
      setIsLoadingAudio(true);
      const textToSpeak = activeTab === 'reflection' ? editableReflection : editableDua;
      
      // Remove HTML tags for better TTS
      const cleanText = textToSpeak
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: cleanText }),
      });

      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.error || 'Не удалось озвучить текст.');
      }

      const base64Audio = payload?.audio as string | undefined;
      
      if (base64Audio) {
        if (!audioContextRef.current) {
          audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 44100 });
        }
        
        const audioContext = audioContextRef.current;
        await audioContext.resume(); // Ensure context is active
        const binaryString = atob(base64Audio);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        
        const arrayBuffer = bytes.buffer;
        const float32Array = new Float32Array(arrayBuffer.byteLength / 2);
        const view = new DataView(arrayBuffer);
        for (let i = 0; i < float32Array.length; i++) {
          float32Array[i] = view.getInt16(i * 2, true) / 32768;
        }
        
        const audioBuffer = audioContext.createBuffer(1, float32Array.length, 24000);
        audioBuffer.getChannelData(0).set(float32Array);
        
        // Setup Analyser for Lip Sync
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.5; // Smoother movement
        analyserRef.current = analyser;
        
        const source = audioContext.createBufferSource();
        source.buffer = audioBuffer;
        
        // Connect nodes: Source -> Analyser -> Destination
        source.connect(analyser);
        analyser.connect(audioContext.destination);
        
        const updateMouth = () => {
          if (!analyserRef.current) return;
          const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
          analyserRef.current.getByteFrequencyData(dataArray);
          
          // Focus on mid-low frequencies where speech power resides
          const speechRange = dataArray.slice(0, 32); 
          const average = speechRange.reduce((a, b) => a + b) / speechRange.length;
          
          // Normalize to 0-1 with higher sensitivity
          const normalized = Math.min(1, average / 90);
          setMouthHeight(normalized);
          
          animationFrameRef.current = requestAnimationFrame(updateMouth);
        };
        
        source.onended = () => {
          setIsPlaying(false);
          audioSourceRef.current = null;
          if (animationFrameRef.current) {
            cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
          }
          setMouthHeight(0);
        };
        
        audioSourceRef.current = source;
        source.start();
        setIsPlaying(true);
        updateMouth();
      }
    } catch (error) {
      console.error("TTS Error:", error);
    } finally {
      setIsLoadingAudio(false);
    }
  };

  const handleShare = async () => {
    const textToShare = activeTab === 'reflection' ? editableReflection : editableDua;
    const cleanText = textToShare
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Свет Родительской Любви',
          text: cleanText,
          url: window.location.href,
        });
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('Share failed:', err);
        }
      }
    } else {
      try {
        await navigator.clipboard.writeText(`${cleanText}\n\n${window.location.href}`);
        setShowCopyFeedback(true);
        setTimeout(() => setShowCopyFeedback(false), 2000);
      } catch (err) {
        console.error('Clipboard copy failed:', err);
      }
    }
  };

  const htmlToReadableText = (html: string) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const blocks = doc.querySelectorAll('h1, h2, h3, p, li');
    if (blocks.length > 0) {
      return Array.from(blocks)
        .map(el => el.textContent?.trim() || '')
        .filter(Boolean)
        .join('\n\n');
    }
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  };

  const handleSaveTextFile = () => {
    const isDua = activeTab === 'dua';
    const rawHtml = isDua ? editableDua : editableReflection;
    const title = isDua ? 'Молитва за родителей' : 'Воспоминания о родителях';
    const dateStr = new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    const bodyText = htmlToReadableText(rawHtml);
    const fullText = `${title}\n${dateStr}\n\n${bodyText}\n\n— «Господи, помилуй их, ведь они воспитывали меня, когда я была мала»\n`;

    const blob = new Blob(['\uFEFF' + fullText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = isDua ? 'molitva-za-roditeley.txt' : 'vospominaniya.txt';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    setShowSaveFeedback(true);
    setTimeout(() => setShowSaveFeedback(false), 2500);
  };

  const handlePrint = () => {
    let isEmbedded = false;
    try {
      isEmbedded = window.self !== window.top;
    } catch {
      isEmbedded = true;
    }

    try {
      window.print();
    } catch {
      // Fallback hint shown below when printing is blocked
    }

    if (isEmbedded) {
      setShowPrintHint(true);
      setTimeout(() => setShowPrintHint(false), 6000);
    }
  };

  useEffect(() => {
    return () => {
      stopAudio();
    };
  }, []);

  // Stop audio when switching tabs
  useEffect(() => {
    stopAudio();
  }, [activeTab]);

  return (
    <div className={`min-h-screen selection:bg-natural-accent/10 font-sans transition-colors duration-1000 ${isVideoMode ? 'bg-black text-white/90' : 'bg-natural-bg text-natural-dark'}`}>
      {/* Background Video */}
      <AnimatePresence>
        {isVideoMode && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.4 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-0 pointer-events-none"
          >
              {!isVideoError ? (
                <video 
                  ref={bgVideoRef}
                  autoPlay 
                  loop 
                  playsInline
                  poster="https://images.unsplash.com/photo-1542273917363-3b1817f69a2d?auto=format&fit=crop&q=80&w=1000"
                  className="w-full h-full object-cover filter blur-[1px] scale-105"
                  onPlay={() => setIsVideoPlaying(true)}
                  onPause={() => setIsVideoPlaying(false)}
                  onError={() => setIsVideoError(true)}
                >
                  <source src="https://assets.mixkit.co/videos/preview/mixkit-forest-stream-in-the-sunlight-529-large.mp4" type="video/mp4" />
                  Ваш браузер не поддерживает видео.
                </video>
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-gray-900 to-black flex items-center justify-center">
                  <div className="text-white/20 text-[10px] uppercase tracking-widest flex flex-col items-center gap-2">
                    <Film className="w-6 h-6 opacity-20" />
                    Видео временно недоступно
                  </div>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/60" />
          </motion.div>
        )}
      </AnimatePresence>
      {/* Top Header Navigation */}
      <header className="p-8 md:p-10 flex flex-col md:flex-row justify-between items-center gap-8 relative z-20">
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="text-2xl font-light tracking-[0.2em] uppercase text-natural-accent"
        >
          Милость
        </motion.div>
        <nav className="flex flex-wrap justify-center items-center gap-4 md:gap-8 text-[10px] md:text-xs tracking-[0.2em] uppercase font-sans text-natural-muted">
            <motion.button
            whileHover={{ scale: 1.05, backgroundColor: isVideoMode ? 'rgba(255,255,255,0.2)' : 'rgba(113, 137, 126, 0.1)' }}
            whileTap={{ scale: 0.95 }}
            onClick={() => {
              setIsVideoMode(!isVideoMode);
              if (!isVideoMode) setIsVideoError(false);
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-full border transition-all duration-500 shadow-sm ${
              isVideoMode 
                ? 'bg-white/20 border-white/40 text-white shadow-[0_0_15px_rgba(255,255,255,0.15)]' 
                : 'bg-white/80 border-natural-border text-natural-dark hover:border-natural-accent/40'
            }`}
            title={isVideoMode ? "Выключить атмосферу" : "Включить атмосферу"}
            id="video-toggle"
          >
            <Stars className="w-3.5 h-3.5" />
            <span className="hidden sm:inline font-bold tracking-widest leading-none">Атмосфера</span>
          </motion.button>

          {isVideoMode && (
            <motion.div 
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 'auto', opacity: 1 }}
              className="flex items-center gap-3 bg-white/10 backdrop-blur-md border border-white/20 px-3 py-1.5 rounded-full overflow-hidden"
            >
              <button
                onClick={() => {
                  if (bgVideoRef.current) {
                    if (isVideoPlaying) bgVideoRef.current.pause();
                    else bgVideoRef.current.play();
                  }
                }}
                className="text-white hover:text-natural-accent transition-colors"
                title={isVideoPlaying ? "Пауза" : "Воспроизвести"}
              >
                {isVideoPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>

              <div className="flex items-center gap-2">
                <Volume2 className="w-3 h-3 text-white/60" />
                <input 
                  type="range" 
                  min="0" 
                  max="1" 
                  step="0.01" 
                  value={videoVolume} 
                  onChange={(e) => setVideoVolume(parseFloat(e.target.value))}
                  className="w-12 accent-white h-1 cursor-pointer"
                />
              </div>

              <div className="flex items-center gap-2 pr-1">
                <input 
                  type="range" 
                  min="0" 
                  max="100" 
                  value={videoProgress} 
                  onChange={(e) => {
                    if (bgVideoRef.current) {
                      const newTime = (parseFloat(e.target.value) / 100) * bgVideoRef.current.duration;
                      bgVideoRef.current.currentTime = newTime;
                    }
                  }}
                  className="w-20 md:w-32 accent-natural-accent h-1 cursor-pointer bg-white/20 rounded-lg appearance-none"
                />
              </div>
            </motion.div>
          )}

          <button 
            onClick={() => setActiveTab('dua')}
            className={`transition-all duration-300 pb-1 border-b cursor-pointer ${activeTab === 'dua' ? 'border-natural-accent ' + (isVideoMode ? 'text-white' : 'text-natural-dark') : 'border-transparent ' + (isVideoMode ? 'text-white/40 hover:text-white' : 'hover:text-natural-dark')}`}
            id="nav-dua"
          >
            Молитва
          </button>
          <button 
            onClick={() => setActiveTab('reflection')}
            className={`transition-all duration-300 pb-1 border-b cursor-pointer ${activeTab === 'reflection' ? 'border-natural-accent ' + (isVideoMode ? 'text-white' : 'text-natural-dark') : 'border-transparent ' + (isVideoMode ? 'text-white/40 hover:text-white' : 'hover:text-natural-dark')}`}
            id="nav-reflection"
          >
            Воспоминания
          </button>
        </nav>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-6 md:px-10 lg:px-20 py-10 md:py-16 flex flex-col lg:flex-row gap-12 lg:gap-20 items-center justify-center min-h-[calc(100vh-200px)]">
        
        {/* Left Side: Context/Intro */}
        <section className="no-print w-full lg:w-5/12 flex flex-col space-y-8">
          <motion.div 
            initial={{ width: 0 }}
            animate={{ width: 48 }}
            className="h-[1px] bg-natural-accent"
          />
          <motion.h1 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className={`text-3xl md:text-4xl italic font-serif font-normal leading-tight transition-colors duration-1000 ${isVideoMode ? 'text-white' : 'text-natural-dark'}`}
          >
            {activeTab === 'reflection' 
              ? "«Их любовь была тихой, постоянной, настоящей...»" 
              : "«За каждую их молитву, за каждый тихий вздох надежды...»"}
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
            className={`text-lg font-light leading-relaxed font-sans transition-colors duration-1000 ${isVideoMode ? 'text-white/70' : 'text-natural-muted'}`}
          >
            {activeTab === 'reflection'
              ? "Мы часто осознаем ценность родительской любви лишь со временем, когда расстояние становится осязаемым, а тишина — громкой."
              : "Когда слов становится мало, остается только молитва — самый чистый способ связи, не знающий границ и времени."}
          </motion.p>
          
          <div className="flex items-center gap-4 pt-4">
            <div className="relative group/avatar">
              <motion.div 
                animate={isPlaying ? { 
                  scale: [1, 1.02 + mouthHeight * 0.03, 1],
                  rotate: [0, (mouthHeight - 0.5) * 2, 0]
                } : {}}
                transition={{ duration: 0.1 }}
                className="w-24 h-24 md:w-32 md:h-32 rounded-3xl overflow-hidden border border-natural-border shadow-xl relative"
              >
                <img 
                  src={hijabAvatar} 
                  alt="Девушка в хиджабе со спины" 
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-top"
                />
                
                <AnimatePresence>
                  {isPlaying && (
                    <motion.div 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="absolute inset-0 bg-natural-accent/10 pointer-events-none mix-blend-overlay"
                    />
                  )}
                </AnimatePresence>
              </motion.div>
              
              {/* Talking Glow Aura */}
              <AnimatePresence>
                {isPlaying && (
                  <motion.div 
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1.2 + mouthHeight * 0.2, opacity: 0.2 + mouthHeight * 0.3 }}
                    exit={{ scale: 0.8, opacity: 0 }}
                    className="absolute -inset-4 bg-natural-accent/20 blur-2xl rounded-full -z-10"
                  />
                )}
              </AnimatePresence>
            </div>
            
            <div className="font-sans">
              <div className={`text-xs font-semibold uppercase tracking-wider transition-colors duration-1000 ${isVideoMode ? 'text-white' : 'text-natural-dark'}`}>
                {activeTab === 'reflection' ? 'Зарема • Голос души' : 'Зарема • Хранительница дуа'}
              </div>
              <div className={`text-[10px] uppercase tracking-widest transition-colors duration-1000 ${isVideoMode ? 'text-white/40' : 'text-natural-muted'}`}>{new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
              
              {/* Voice indicator bar */}
              <div className="h-4 flex items-center gap-0.5 mt-1">
                {[...Array(6)].map((_, i) => (
                  <motion.div 
                    key={i}
                    animate={isPlaying ? { height: 4 + Math.random() * (12 * mouthHeight) } : { height: 4 }}
                    className={`w-0.5 rounded-full ${isVideoMode ? 'bg-white/40' : 'bg-natural-accent/40'}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className={`pt-8 border-t transition-colors duration-1000 ${isVideoMode ? 'border-white/10' : 'border-natural-divider'}`}>
            <div className="flex items-center justify-between mb-4">
              <h3 className={`text-xs font-bold uppercase tracking-[0.2em] transition-colors duration-1000 ${isVideoMode ? 'text-white/80' : 'text-natural-accent'}`}>Голосовые заметки</h3>
              {isRecording ? (
                <div className="flex items-center gap-2 text-red-500 animate-pulse">
                  <div className="w-2 h-2 bg-red-500 rounded-full" />
                  <span className="text-[10px] font-bold uppercase tracking-widest">{formatTime(recordingTime)}</span>
                </div>
              ) : voiceNotes.length > 0 ? (
                <button
                  type="button"
                  onClick={clearAllVoiceNotes}
                  className="text-[10px] font-semibold uppercase tracking-widest text-natural-muted hover:text-red-500 transition-colors flex items-center gap-1 cursor-pointer"
                  id="clear-voice-notes"
                >
                  <Trash2 className="w-3 h-3" />
                  Удалить все
                </button>
              ) : null}
            </div>

            <div className="flex gap-4 mb-6">
              {!isRecording ? (
                <motion.button 
                  whileHover={{ scale: 1.02, y: -2 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={startRecording}
                  className={`flex-1 flex items-center justify-center gap-2 py-4 rounded-2xl border transition-all duration-300 shadow-sm hover:shadow-md ${isVideoMode ? 'bg-white/10 border-white/20 text-white hover:border-natural-accent' : 'bg-white border-natural-border text-natural-dark hover:border-natural-accent hover:text-natural-accent'}`}
                  id="start-recording"
                >
                  <Mic className="w-4 h-4" />
                  <span className="text-xs font-semibold uppercase tracking-widest">Записать</span>
                </motion.button>
              ) : (
                <motion.button 
                  animate={{ scale: [1, 1.02, 1] }}
                  transition={{ duration: 1.5, repeat: Infinity }}
                  onClick={stopRecording}
                  className="flex-1 flex items-center justify-center gap-2 py-4 rounded-2xl bg-red-50 border border-red-200 text-red-600 hover:bg-red-100 transition-all duration-300"
                  id="stop-recording"
                >
                  <Square className="w-4 h-4 fill-current" />
                  <span className="text-xs font-semibold uppercase tracking-widest">Остановить</span>
                </motion.button>
              )}
            </div>

            <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
              <AnimatePresence initial={false}>
                {voiceNotes.length === 0 && !isRecording && (
                    <motion.p 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="text-[10px] text-natural-muted/60 italic text-center py-4"
                    >
                      Нет сохраненных записей
                    </motion.p>
                )}
                {voiceNotes.map((note) => (
                  <VoiceNoteItem 
                    key={note.id} 
                    note={note} 
                    isVideoMode={isVideoMode} 
                    onDelete={deleteVoiceNote} 
                  />
                ))}
              </AnimatePresence>
            </div>
          </div>
        </section>

        {/* Right Side: Tabbed Content */}
        <section className="w-full lg:w-7/12">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              whileHover={{ scale: 1.002, borderColor: isVideoMode ? 'rgba(255,255,255,0.2)' : 'rgba(113, 137, 126, 0.3)' }}
              transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              className={`rounded-[32px] p-8 md:p-12 shadow-sm border relative group overflow-hidden transition-all duration-1000 ${isVideoMode ? 'bg-black/60 border-white/10 backdrop-blur-md shadow-white/5 text-white' : 'bg-white border-natural-border text-natural-dark'}`}
            >
              {/* Decorative Floating Initial */}
              <motion.div 
                initial={{ rotate: -15, scale: 0.8 }}
                animate={{ rotate: 0, scale: 1 }}
                className="absolute -top-4 -left-4 w-12 h-12 bg-natural-accent rounded-full flex items-center justify-center text-white italic text-xl font-serif shadow-lg z-10"
              >
                {activeTab === 'reflection' ? 'S' : 'D'}
              </motion.div>

              {/* Action Buttons Overlay */}
              <div className="no-print absolute top-8 right-8 flex gap-3 z-10">
                {!isEditing && (
                  <>
                    <motion.button
                      whileHover={{ scale: 1.1, rotate: 5 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={startEditing}
                      className="p-3 rounded-full bg-natural-bg/80 backdrop-blur-sm border border-natural-border text-natural-accent hover:bg-natural-accent hover:text-white transition-all duration-300 shadow-sm"
                      title="Редактировать"
                      id="edit-btn"
                    >
                      <Edit3 className="w-5 h-5" />
                    </motion.button>
                    <motion.button
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={playTTS}
                      disabled={isLoadingAudio}
                      className="p-3 rounded-full bg-natural-bg/80 backdrop-blur-sm border border-natural-border text-natural-accent hover:bg-natural-accent hover:text-white transition-all duration-300 shadow-sm"
                      title={isPlaying ? "Остановить" : "Прослушать"}
                      id="tts-btn"
                    >
                      {isLoadingAudio ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : isPlaying ? (
                        <VolumeX className="w-5 h-5" />
                      ) : (
                        <Volume2 className="w-5 h-5" />
                      )}
                    </motion.button>
                  </>
                )}
                {isEditing && (
                  <>
                    <motion.button
                      whileHover={{ scale: 1.1 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={saveEdit}
                      className="p-3 rounded-full bg-green-500/10 backdrop-blur-sm border border-green-500/20 text-green-600 hover:bg-green-500 hover:text-white transition-all duration-300 shadow-sm"
                      title="Сохранить"
                    >
                      <Save className="w-5 h-5" />
                    </motion.button>
                    <motion.button
                      whileHover={{ scale: 1.1, rotate: 90 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={cancelEdit}
                      className="p-3 rounded-full bg-red-500/10 backdrop-blur-sm border border-red-500/20 text-red-600 hover:bg-red-500 hover:text-white transition-all duration-300 shadow-sm"
                      title="Отмена"
                    >
                      <X className="w-5 h-5" />
                    </motion.button>
                  </>
                )}
              </div>
              
              <div className="markdown-body text-lg md:text-xl font-serif italic leading-relaxed pt-8 min-h-[300px]">
                {isEditing ? (
                  <div className="quill-editor-container">
                    <ReactQuill
                      theme="snow"
                      value={tempText}
                      onChange={setTempText}
                      modules={quillModules}
                      formats={quillFormats}
                      className={`${isVideoMode ? 'text-white' : 'text-natural-dark'}`}
                      placeholder="Напишите свои мысли здесь..."
                    />
                  </div>
                ) : (
                  <div className={isVideoMode ? 'text-white' : 'text-natural-dark'}>
                    <div dangerouslySetInnerHTML={{ __html: activeTab === 'reflection' ? editableReflection : editableDua }} />
                  </div>
                )}
              </div>

              <div className="mt-8 pt-8 border-t border-natural-divider flex flex-col md:flex-row justify-between items-center gap-6">
                <div className="font-sans text-[10px] uppercase tracking-[0.2em] text-natural-muted text-center md:text-left">
                  {activeTab === 'dua' ? 'Садака Джария • Непрерывная милость' : 'Светлая Память • Сердце помнит'}
                </div>
                <div className="no-print flex flex-wrap justify-center gap-3">
                  <button 
                    type="button"
                    onClick={handleShare}
                    className={`flex items-center gap-2 border font-sans text-[10px] uppercase tracking-widest px-5 py-3.5 rounded-full transition-all duration-300 relative cursor-pointer ${isVideoMode ? 'bg-white/10 border-white/20 text-white hover:bg-natural-accent hover:border-natural-accent' : 'border-natural-accent/30 text-natural-accent hover:bg-natural-accent hover:text-white'}`}
                    id="share-btn"
                  >
                    {showCopyFeedback ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Скопировано
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3.5 h-3.5" /> Поделиться
                      </>
                    )}
                  </button>
                  <button 
                    type="button"
                    onClick={isEditing ? saveEdit : handleSaveTextFile}
                    className="flex items-center gap-2 bg-natural-accent text-white font-sans text-[10px] uppercase tracking-widest px-6 py-3.5 rounded-full hover:bg-natural-dark transition-all duration-300 shadow-md hover:shadow-lg active:scale-95 cursor-pointer"
                    id="save-or-print-btn"
                  >
                    {isEditing ? (
                      <>
                        <Save className="w-3.5 h-3.5" /> Сохранить изменения
                      </>
                    ) : showSaveFeedback ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Сохранено
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" /> {activeTab === 'dua' ? 'Амин • Сохранить' : 'Сохранить'}
                      </>
                    )}
                  </button>
                  {!isEditing && (
                    <button
                      type="button"
                      onClick={handlePrint}
                      className={`flex items-center gap-2 border font-sans text-[10px] uppercase tracking-widest px-4 py-3.5 rounded-full transition-all duration-300 cursor-pointer ${isVideoMode ? 'bg-white/10 border-white/20 text-white hover:bg-white/20' : 'border-natural-border text-natural-muted hover:border-natural-accent hover:text-natural-accent'}`}
                      title="Печать"
                      aria-label="Печать"
                      id="print-btn"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Печать</span>
                    </button>
                  )}
                </div>
              </div>
              {showPrintHint && (
                <p className="no-print mt-4 text-center md:text-right text-[11px] font-sans text-natural-muted">
                  Если окно печати не открылось, откройте приложение в отдельной вкладке браузера или нажмите «Сохранить», чтобы скачать файл.
                </p>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Emotional Keywords Footer */}
          <div className={`no-print mt-8 flex justify-around font-sans text-[9px] md:text-[10px] uppercase tracking-[0.25em] transition-colors duration-1000 ${isVideoMode ? 'text-white/40' : 'text-natural-muted/60'}`}>
            <div className="flex items-center gap-2">
              <span className="w-1 h-1 bg-natural-muted/40 rounded-full"></span> Искренность
            </div>
            <div className="flex items-center gap-2">
              <span className="w-1 h-1 bg-natural-muted/40 rounded-full"></span> Покаяние
            </div>
            <div className="flex items-center gap-2">
              <span className="w-1 h-1 bg-natural-muted/40 rounded-full"></span> Благодарность
            </div>
          </div>
        </section>
      </main>

      {/* Bottom Music Player & Playlist */}
      <div className="no-print relative z-10 flex flex-col items-center gap-3 px-6 pb-10">
        <div className={`w-full max-w-xl flex flex-col items-center gap-3`}>
          <div className={`flex flex-wrap items-center justify-center gap-2.5 md:gap-3 backdrop-blur-sm border px-4 md:px-5 py-2.5 rounded-full shadow-sm transition-all duration-500 ${isVideoMode ? 'bg-black/30 border-white/15' : 'bg-white/80 border-natural-border hover:border-natural-accent/40'}`}>
            {playlist.length > 1 && (
              <button
                type="button"
                onClick={playPrevTrack}
                className={`p-1 transition-colors cursor-pointer ${isVideoMode ? 'text-white/70 hover:text-white' : 'text-natural-muted hover:text-natural-accent'}`}
                title="Предыдущая песня"
                aria-label="Предыдущая песня"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
            )}

            <motion.button
              type="button"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={toggleMusic}
              className={`flex items-center gap-2 transition-all duration-300 cursor-pointer text-xs uppercase tracking-[0.15em] font-sans ${isMusicPlaying ? 'text-natural-accent font-semibold' : isVideoMode ? 'text-white/80 hover:text-white' : 'text-natural-muted hover:text-natural-dark'}`}
              title={isMusicPlaying ? "Пауза" : "Воспроизвести"}
              id="music-toggle"
            >
              {isMusicPlaying ? <Music className="w-4 h-4 animate-pulse shrink-0" /> : <Music2 className="w-4 h-4 shrink-0" />}
              <span className="max-w-[160px] truncate normal-case tracking-normal text-xs font-medium">
                {playlist.find(t => t.id === currentTrackId)?.name || (isMusicPlaying ? 'Музыка включена' : 'Музыка')}
              </span>
            </motion.button>

            {playlist.length > 1 && (
              <button
                type="button"
                onClick={playNextTrack}
                className={`p-1 transition-colors cursor-pointer ${isVideoMode ? 'text-white/70 hover:text-white' : 'text-natural-muted hover:text-natural-accent'}`}
                title="Следующая песня"
                aria-label="Следующая песня"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            )}

            <div className="h-4 w-[1px] bg-natural-divider" />

            <input
              ref={songInputRef}
              type="file"
              accept="audio/*,.mp3,.m4a,.wav,.ogg,.aac,.flac"
              multiple
              onChange={handleSongUpload}
              className="hidden"
              id="upload-song-input"
            />
            <motion.button
              type="button"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => songInputRef.current?.click()}
              className={`flex items-center gap-1.5 transition-colors cursor-pointer text-[11px] uppercase tracking-[0.15em] font-sans ${isVideoMode ? 'text-white/75 hover:text-white' : 'text-natural-muted hover:text-natural-accent'}`}
              title="Добавить песни с телефона"
              aria-label="Добавить песни с телефона"
              id="upload-song-btn"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span>Добавить</span>
            </motion.button>

            {playlist.length > 0 && (
              <>
                <div className="h-4 w-[1px] bg-natural-divider" />
                <button
                  type="button"
                  onClick={() => setIsPlaylistOpen(prev => !prev)}
                  className={`flex items-center gap-1.5 transition-colors cursor-pointer text-[11px] font-sans ${
                    isPlaylistOpen
                      ? 'text-natural-accent font-semibold'
                      : isVideoMode ? 'text-white/75 hover:text-white' : 'text-natural-muted hover:text-natural-accent'
                  }`}
                  title="Открыть плейлист"
                  aria-label="Открыть плейлист"
                  id="toggle-playlist-btn"
                >
                  <ListMusic className="w-3.5 h-3.5 shrink-0" />
                  <span>{playlist.length}</span>
                </button>
              </>
            )}

            {isMusicPlaying && (
              <motion.div 
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 'auto', opacity: 1 }}
                className="flex items-center gap-2 overflow-hidden"
              >
                <div className="h-4 w-[1px] bg-natural-divider" />
                <input 
                  type="range" 
                  min="0" 
                  max="1" 
                  step="0.01" 
                  value={musicVolume} 
                  onChange={(e) => setMusicVolume(parseFloat(e.target.value))}
                  className="w-20 md:w-24 accent-natural-accent h-1 cursor-pointer opacity-70 hover:opacity-100 transition-opacity"
                />
              </motion.div>
            )}
          </div>

          {musicUploadError && (
            <span className="text-[11px] text-red-500 tracking-normal normal-case">
              {musicUploadError}
            </span>
          )}

          <AnimatePresence>
            {isPlaylistOpen && playlist.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25 }}
                className={`w-full rounded-2xl border p-4 shadow-sm backdrop-blur-md transition-colors duration-500 ${isVideoMode ? 'bg-black/45 border-white/15 text-white' : 'bg-white/85 border-natural-border text-natural-dark'}`}
              >
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-natural-divider">
                  <span className={`text-[10px] font-bold uppercase tracking-[0.2em] ${isVideoMode ? 'text-white/80' : 'text-natural-accent'}`}>
                    Мой плейлист ({playlist.length})
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => songInputRef.current?.click()}
                      className={`flex items-center gap-1 text-[10px] uppercase tracking-widest cursor-pointer transition-colors ${isVideoMode ? 'text-white/70 hover:text-white' : 'text-natural-muted hover:text-natural-accent'}`}
                    >
                      <Plus className="w-3 h-3" />
                      Ещё
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPlaylistOpen(false)}
                      className={`cursor-pointer transition-colors ${isVideoMode ? 'text-white/60 hover:text-white' : 'text-natural-muted hover:text-natural-dark'}`}
                      aria-label="Скрыть плейлист"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1 custom-scrollbar">
                  {playlist.map((track, idx) => {
                    const isActive = track.id === currentTrackId;
                    return (
                      <div
                        key={track.id}
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border transition-all ${
                          isActive
                            ? isVideoMode
                              ? 'bg-white/15 border-white/25'
                              : 'bg-natural-bg border-natural-accent/40'
                            : isVideoMode
                              ? 'bg-white/5 border-transparent hover:bg-white/10'
                              : 'bg-white/50 border-transparent hover:bg-natural-bg/70'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectTrack(track)}
                          className={`flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer`}
                        >
                          <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[10px] ${
                            isActive
                              ? 'bg-natural-accent text-white'
                              : isVideoMode
                                ? 'bg-white/10 text-white/70'
                                : 'bg-natural-divider/60 text-natural-muted'
                          }`}>
                            {isActive && isMusicPlaying ? (
                              <Pause className="w-3 h-3" />
                            ) : isActive ? (
                              <Play className="w-3 h-3 fill-current" />
                            ) : (
                              idx + 1
                            )}
                          </span>
                          <span className={`text-xs truncate ${isActive ? 'font-semibold text-natural-accent' : isVideoMode ? 'text-white/90' : 'text-natural-dark'}`}>
                            {track.name}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removePlaylistTrack(track.id)}
                          title="Удалить песню"
                          aria-label="Удалить песню"
                          className="p-1.5 rounded-lg text-natural-muted/70 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <footer className={`py-10 border-t transition-colors duration-1000 flex flex-col md:flex-row items-center px-6 md:px-20 justify-between font-sans text-[10px] uppercase tracking-[0.15em] gap-4 text-center ${isVideoMode ? 'border-white/10 text-white/40' : 'border-natural-divider text-natural-muted'}`}>
        <div>© {new Date().getFullYear()} Молитва Сердца</div>
        <div className={`italic normal-case font-serif text-sm opacity-80 transition-colors duration-1000 ${isVideoMode ? 'text-white' : 'text-natural-accent'}`}>
          «Господи, помилуй их, ведь они воспитывали меня, когда я была мала»
        </div>
      </footer>
    </div>
  );
}

// Remove TabButton as it's no longer used in the new design structure

