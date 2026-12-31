export interface VoiceModelAccuracy {
  readonly grade: string
  readonly errorPercent: number
}

export interface VoiceModelBenchmark {
  readonly accuracy: Readonly<Record<string, VoiceModelAccuracy>>
  readonly secondsPer30s: {
    readonly cpu: number | null
    readonly accelerated: number | null
  }
}

export interface VoiceCatalogModel {
  readonly id: string
  readonly revision: string
  readonly name: string
  readonly description: string
  readonly filename: string
  readonly size: number
  readonly sha256: string
  readonly license: string
  readonly languages: ReadonlyArray<string>
  readonly benchmark: VoiceModelBenchmark
  readonly recommended: boolean
  readonly supportsStreaming: boolean
  readonly supportsLanguageDetection: boolean
  readonly supportsTranslation: boolean
}

export const TINYASR_VOICE_MODEL_ID = "tinyasr" as const

export const VOICE_CATALOG_MODELS: ReadonlyArray<VoiceCatalogModel> = [
  {
    "id": "handy-computer/cohere-transcribe-2.0-gguf",
    "revision": "c5ee570b152bafdede71a08da15a10526d889209",
    "name": "Cohere Transcribe 2",
    "description": "Most accurate multilingual model in 14 languages. Best with a GPU",
    "filename": "cohere-transcribe-2.0-Q8_0.gguf",
    "size": 2352361856,
    "sha256": "5541edf296d1c2eac72aa299d653ad750dc1161c8986e1a3df560c3f1507d9ca",
    "license": "apache-2.0",
    "languages": [
      "en",
      "fr",
      "de",
      "it",
      "es",
      "pt",
      "el",
      "nl",
      "pl",
      "zh",
      "ja",
      "ko",
      "vi",
      "ar"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "A",
          "errorPercent": 3.27
        },
        "fr": {
          "grade": "A",
          "errorPercent": 3.68
        },
        "de": {
          "grade": "A",
          "errorPercent": 3.31
        },
        "it": {
          "grade": "A+",
          "errorPercent": 1.99
        },
        "es": {
          "grade": "A+",
          "errorPercent": 2.92
        },
        "pt": {
          "grade": "A",
          "errorPercent": 3.54
        },
        "el": {
          "grade": "B+",
          "errorPercent": 5.32
        },
        "nl": {
          "grade": "A-",
          "errorPercent": 4.48
        },
        "pl": {
          "grade": "A",
          "errorPercent": 3.72
        },
        "zh": {
          "grade": "B",
          "errorPercent": 7.63
        },
        "ja": {
          "grade": "A+",
          "errorPercent": 3.14
        },
        "ko": {
          "grade": "A-",
          "errorPercent": 4.05
        },
        "vi": {
          "grade": "A-",
          "errorPercent": 4.15
        },
        "ar": {
          "grade": "B-",
          "errorPercent": 9.19
        }
      },
      "secondsPer30s": {
        "cpu": 5.899705014749262,
        "accelerated": 3.1880977683315623
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/cohere-transcribe-2.0-nano-gguf",
    "revision": "e964315c3683c5c767418452ccce0819f455ac11",
    "name": "Cohere Transcribe 2 Nano",
    "description": "Fast, accurate dictation in 14 languages on any hardware",
    "filename": "cohere-transcribe-2.0-nano-Q8_0.gguf",
    "size": 527797280,
    "sha256": "2afb16bce03e75f2c25aefc3dbc0eaba8734a98a6ddb3bba50147d6b6fcbcd89",
    "license": "apache-2.0",
    "languages": [
      "en",
      "fr",
      "de",
      "it",
      "es",
      "pt",
      "el",
      "nl",
      "pl",
      "zh",
      "ja",
      "ko",
      "vi",
      "ar"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "A-",
          "errorPercent": 4.05
        },
        "fr": {
          "grade": "A-",
          "errorPercent": 4.86
        },
        "de": {
          "grade": "A-",
          "errorPercent": 4.4
        },
        "it": {
          "grade": "A+",
          "errorPercent": 2.25
        },
        "es": {
          "grade": "A",
          "errorPercent": 3.31
        },
        "pt": {
          "grade": "A-",
          "errorPercent": 4.16
        },
        "el": {
          "grade": "B-",
          "errorPercent": 8.07
        },
        "nl": {
          "grade": "B+",
          "errorPercent": 5.38
        },
        "pl": {
          "grade": "B",
          "errorPercent": 6.34
        },
        "zh": {
          "grade": "C+",
          "errorPercent": 10.04
        },
        "ja": {
          "grade": "A-",
          "errorPercent": 4.57
        },
        "ko": {
          "grade": "A-",
          "errorPercent": 4.77
        },
        "vi": {
          "grade": "B",
          "errorPercent": 6.71
        },
        "ar": {
          "grade": "C+",
          "errorPercent": 10.42
        }
      },
      "secondsPer30s": {
        "cpu": 1.5852047556142668,
        "accelerated": 0.9572431397574984
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/parakeet-unified-en-0.6b-gguf",
    "revision": "7e948f21b7bdbac698d3318db9d350f1096f3b6c",
    "name": "Parakeet Unified English 0.6B",
    "description": "Best all-around choice for English dictation",
    "filename": "parakeet-unified-en-0.6b-Q8_0.gguf",
    "size": 731357568,
    "sha256": "4b50b6dd862bf6e346929aaf4f5eaacec003bfa3f56462d6c874b41ef2f38795",
    "license": "other",
    "languages": [
      "en"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "A-",
          "errorPercent": 3.99
        }
      },
      "secondsPer30s": {
        "cpu": 2.149767108563239,
        "accelerated": 1.1867088607594936
      }
    },
    "recommended": true,
    "supportsStreaming": true,
    "supportsLanguageDetection": false,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/nemotron-3.5-asr-streaming-0.6b-gguf",
    "revision": "6d44e540bc31b0de1dbe174a3cea87f53a7f22fb",
    "name": "Nemotron Streaming 3.5",
    "description": "Fast and accurate transcription in many European languages",
    "filename": "nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf",
    "size": 751094240,
    "sha256": "b94545b313b3223fda7b2857a52681da813935c2127643d1e9ff0c23d988089c",
    "license": "other",
    "languages": [
      "en",
      "es",
      "fr",
      "it",
      "pt",
      "nl",
      "de",
      "tr",
      "ru",
      "ar",
      "hi",
      "ja",
      "ko",
      "vi",
      "uk",
      "pl",
      "sv",
      "cs",
      "nb",
      "da",
      "bg",
      "fi",
      "hr",
      "sk",
      "zh",
      "hu",
      "ro",
      "et"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "B",
          "errorPercent": 7.9
        },
        "es": {
          "grade": "B",
          "errorPercent": 6.3
        },
        "fr": {
          "grade": "C+",
          "errorPercent": 10.78
        },
        "it": {
          "grade": "B+",
          "errorPercent": 5.78
        },
        "pt": {
          "grade": "B-",
          "errorPercent": 8.52
        },
        "nl": {
          "grade": "C",
          "errorPercent": 13.61
        },
        "de": {
          "grade": "C+",
          "errorPercent": 10.33
        },
        "tr": {
          "grade": "C",
          "errorPercent": 15.4
        },
        "ru": {
          "grade": "C",
          "errorPercent": 12.61
        },
        "ar": {
          "grade": "C-",
          "errorPercent": 15.93
        },
        "hi": {
          "grade": "B-",
          "errorPercent": 8.61
        },
        "ja": {
          "grade": "C",
          "errorPercent": 13.52
        },
        "ko": {
          "grade": "B-",
          "errorPercent": 8.89
        },
        "vi": {
          "grade": "C",
          "errorPercent": 13.96
        },
        "uk": {
          "grade": "C",
          "errorPercent": 14.88
        },
        "pl": {
          "grade": "C-",
          "errorPercent": 17.54
        },
        "sv": {
          "grade": "D",
          "errorPercent": 24.32
        },
        "cs": {
          "grade": "D",
          "errorPercent": 23
        },
        "nb": {
          "grade": "C-",
          "errorPercent": 19.24
        },
        "da": {
          "grade": "D",
          "errorPercent": 28.51
        },
        "bg": {
          "grade": "D",
          "errorPercent": 22.02
        },
        "fi": {
          "grade": "D",
          "errorPercent": 21.91
        },
        "hr": {
          "grade": "D",
          "errorPercent": 26.21
        },
        "sk": {
          "grade": "D",
          "errorPercent": 23.25
        },
        "zh": {
          "grade": "C-",
          "errorPercent": 18.87
        },
        "hu": {
          "grade": "F",
          "errorPercent": 32.12
        },
        "ro": {
          "grade": "D",
          "errorPercent": 28.28
        },
        "et": {
          "grade": "F",
          "errorPercent": 31.84
        }
      },
      "secondsPer30s": {
        "cpu": 2.8328611898016995,
        "accelerated": 1.7508024511234315
      }
    },
    "recommended": true,
    "supportsStreaming": true,
    "supportsLanguageDetection": true,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/canary-180m-flash-gguf",
    "revision": "46b86384d1db59108d6e060a0fc00924cb58499f",
    "name": "Canary 180M Flash",
    "description": "Tiny, fast, and runs well on any hardware",
    "filename": "canary-180m-flash-Q8_0.gguf",
    "size": 218447648,
    "sha256": "f942ab746040b531a29ab78ca3afc8dc9564efd8e4c942b5541e53644be9c408",
    "license": "cc-by-4.0",
    "languages": [
      "en",
      "de",
      "es",
      "fr"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "B+",
          "errorPercent": 5.98
        },
        "de": {
          "grade": "B",
          "errorPercent": 7.33
        },
        "es": {
          "grade": "B",
          "errorPercent": 6.54
        },
        "fr": {
          "grade": "B-",
          "errorPercent": 8.53
        }
      },
      "secondsPer30s": {
        "cpu": 1.3805798435342844,
        "accelerated": 0.9067553271875473
      }
    },
    "recommended": true,
    "supportsStreaming": false,
    "supportsLanguageDetection": false,
    "supportsTranslation": true
  },
  {
    "id": "handy-computer/whisper-medium-gguf",
    "revision": "ec78f06fded51aa82cde751678b78f76f78c8b7f",
    "name": "Whisper Medium",
    "description": "Broadest language support, but may run a bit slow",
    "filename": "whisper-medium-Q8_0.gguf",
    "size": 831538144,
    "sha256": "09e6a65e7de377aa5b10bae24608bc6f8ca2ed04b3993ef10d4a02bcd9a82adf",
    "license": "apache-2.0",
    "languages": [
      "af",
      "am",
      "ar",
      "as",
      "az",
      "ba",
      "be",
      "bg",
      "bn",
      "bo",
      "br",
      "bs",
      "ca",
      "cs",
      "cy",
      "da",
      "de",
      "el",
      "en",
      "es",
      "et",
      "eu",
      "fa",
      "fi",
      "fo",
      "fr",
      "gl",
      "gu",
      "haw",
      "ha",
      "he",
      "hi",
      "hr",
      "ht",
      "hu",
      "hy",
      "id",
      "is",
      "it",
      "ja",
      "jw",
      "ka",
      "kk",
      "km",
      "kn",
      "ko",
      "la",
      "lb",
      "ln",
      "lo",
      "lt",
      "lv",
      "mg",
      "mi",
      "mk",
      "ml",
      "mn",
      "mr",
      "ms",
      "mt",
      "my",
      "ne",
      "nl",
      "nn",
      "no",
      "oc",
      "pa",
      "pl",
      "ps",
      "pt",
      "ro",
      "ru",
      "sa",
      "sd",
      "si",
      "sk",
      "sl",
      "sn",
      "so",
      "sq",
      "sr",
      "su",
      "sv",
      "sw",
      "ta",
      "te",
      "tg",
      "th",
      "tk",
      "tl",
      "tr",
      "tt",
      "uk",
      "ur",
      "uz",
      "vi",
      "yi",
      "yo",
      "zh"
    ],
    "benchmark": {
      "accuracy": {
        "af": {
          "grade": "F",
          "errorPercent": 47.33
        },
        "am": {
          "grade": "F",
          "errorPercent": 116.27
        },
        "ar": {
          "grade": "D",
          "errorPercent": 21.9
        },
        "as": {
          "grade": "F",
          "errorPercent": 101.63
        },
        "az": {
          "grade": "F",
          "errorPercent": 34.57
        },
        "be": {
          "grade": "F",
          "errorPercent": 61.87
        },
        "bg": {
          "grade": "D",
          "errorPercent": 23
        },
        "bn": {
          "grade": "F",
          "errorPercent": 102.52
        },
        "bs": {
          "grade": "D",
          "errorPercent": 26.69
        },
        "ca": {
          "grade": "B-",
          "errorPercent": 8.02
        },
        "cs": {
          "grade": "D",
          "errorPercent": 22.85
        },
        "cy": {
          "grade": "F",
          "errorPercent": 40.08
        },
        "da": {
          "grade": "D",
          "errorPercent": 21.17
        },
        "de": {
          "grade": "B+",
          "errorPercent": 6.23
        },
        "el": {
          "grade": "D",
          "errorPercent": 20.06
        },
        "en": {
          "grade": "A-",
          "errorPercent": 4.64
        },
        "es": {
          "grade": "A",
          "errorPercent": 3.8
        },
        "et": {
          "grade": "F",
          "errorPercent": 31.52
        },
        "fa": {
          "grade": "F",
          "errorPercent": 42.57
        },
        "fi": {
          "grade": "C",
          "errorPercent": 14.67
        },
        "fr": {
          "grade": "B-",
          "errorPercent": 8.07
        },
        "gl": {
          "grade": "D",
          "errorPercent": 22.24
        },
        "gu": {
          "grade": "F",
          "errorPercent": 104.11
        },
        "ha": {
          "grade": "F",
          "errorPercent": 95.12
        },
        "he": {
          "grade": "F",
          "errorPercent": 33.69
        },
        "hi": {
          "grade": "D",
          "errorPercent": 26.09
        },
        "hr": {
          "grade": "D",
          "errorPercent": 21.19
        },
        "hu": {
          "grade": "D",
          "errorPercent": 26.07
        },
        "hy": {
          "grade": "F",
          "errorPercent": 58.42
        },
        "id": {
          "grade": "C+",
          "errorPercent": 10.79
        },
        "is": {
          "grade": "F",
          "errorPercent": 51.6
        },
        "it": {
          "grade": "A-",
          "errorPercent": 4.17
        },
        "ja": {
          "grade": "B",
          "errorPercent": 7.35
        },
        "jw": {
          "grade": "F",
          "errorPercent": 73.01
        },
        "ka": {
          "grade": "F",
          "errorPercent": 128.01
        },
        "kk": {
          "grade": "F",
          "errorPercent": 53.09
        },
        "km": {
          "grade": "F",
          "errorPercent": 108.92
        },
        "kn": {
          "grade": "F",
          "errorPercent": 87.3
        },
        "ko": {
          "grade": "B+",
          "errorPercent": 5.46
        },
        "lb": {
          "grade": "F",
          "errorPercent": 98.33
        },
        "ln": {
          "grade": "F",
          "errorPercent": 92.09
        },
        "lo": {
          "grade": "F",
          "errorPercent": 101.16
        },
        "lt": {
          "grade": "F",
          "errorPercent": 43.34
        },
        "lv": {
          "grade": "F",
          "errorPercent": 33.58
        },
        "mi": {
          "grade": "F",
          "errorPercent": 95.79
        },
        "mk": {
          "grade": "D",
          "errorPercent": 24.75
        },
        "ml": {
          "grade": "F",
          "errorPercent": 101
        },
        "mn": {
          "grade": "F",
          "errorPercent": 110.55
        },
        "mr": {
          "grade": "F",
          "errorPercent": 58.43
        },
        "ms": {
          "grade": "C",
          "errorPercent": 13.23
        },
        "mt": {
          "grade": "F",
          "errorPercent": 85.06
        },
        "my": {
          "grade": "F",
          "errorPercent": 117.51
        },
        "ne": {
          "grade": "F",
          "errorPercent": 54.08
        },
        "nl": {
          "grade": "C+",
          "errorPercent": 10.4
        },
        "no": {
          "grade": "C",
          "errorPercent": 13.66
        },
        "oc": {
          "grade": "F",
          "errorPercent": 81.55
        },
        "pa": {
          "grade": "F",
          "errorPercent": 103.19
        },
        "pl": {
          "grade": "B-",
          "errorPercent": 8.59
        },
        "ps": {
          "grade": "F",
          "errorPercent": 105.77
        },
        "pt": {
          "grade": "B+",
          "errorPercent": 5.07
        },
        "ro": {
          "grade": "D",
          "errorPercent": 24.17
        },
        "ru": {
          "grade": "B",
          "errorPercent": 7.3
        },
        "sd": {
          "grade": "F",
          "errorPercent": 132.27
        },
        "sk": {
          "grade": "C-",
          "errorPercent": 18.73
        },
        "sl": {
          "grade": "F",
          "errorPercent": 33.98
        },
        "sn": {
          "grade": "F",
          "errorPercent": 134.28
        },
        "so": {
          "grade": "F",
          "errorPercent": 102.63
        },
        "sr": {
          "grade": "F",
          "errorPercent": 55.14
        },
        "sv": {
          "grade": "C+",
          "errorPercent": 12.47
        },
        "sw": {
          "grade": "F",
          "errorPercent": 57.09
        },
        "ta": {
          "grade": "D",
          "errorPercent": 23.72
        },
        "te": {
          "grade": "F",
          "errorPercent": 102.69
        },
        "tg": {
          "grade": "F",
          "errorPercent": 76.32
        },
        "th": {
          "grade": "C-",
          "errorPercent": 16.08
        },
        "tl": {
          "grade": "C-",
          "errorPercent": 18.36
        },
        "tr": {
          "grade": "B-",
          "errorPercent": 9.35
        },
        "uk": {
          "grade": "C+",
          "errorPercent": 11.59
        },
        "ur": {
          "grade": "D",
          "errorPercent": 28.67
        },
        "uz": {
          "grade": "F",
          "errorPercent": 115.02
        },
        "vi": {
          "grade": "C",
          "errorPercent": 13.74
        },
        "yo": {
          "grade": "F",
          "errorPercent": 109
        },
        "zh": {
          "grade": "C",
          "errorPercent": 13.13
        }
      },
      "secondsPer30s": {
        "cpu": 15.584415584415584,
        "accelerated": 7.343941248470013
      }
    },
    "recommended": true,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": true
  },
  {
    "id": "handy-computer/parakeet-tdt-0.6b-v3-gguf",
    "revision": "85ac09ea12fc4b1112fa76810059364bc6adc9de",
    "name": "Parakeet TDT 0.6B v3",
    "description": "Fast and accurate, great overall multilingual pick",
    "filename": "parakeet-tdt-0.6b-v3-Q8_0.gguf",
    "size": 739508576,
    "sha256": "5859f77944efcd8eafa23a6350731960b2b55b2203df51f319665c807d802cc7",
    "license": "cc-by-4.0",
    "languages": [
      "bg",
      "hr",
      "cs",
      "da",
      "nl",
      "en",
      "et",
      "fi",
      "fr",
      "de",
      "el",
      "hu",
      "it",
      "lv",
      "lt",
      "mt",
      "pl",
      "pt",
      "ro",
      "ru",
      "sk",
      "sl",
      "es",
      "sv",
      "uk"
    ],
    "benchmark": {
      "accuracy": {
        "bg": {
          "grade": "C",
          "errorPercent": 12.81
        },
        "hr": {
          "grade": "C+",
          "errorPercent": 12.59
        },
        "cs": {
          "grade": "C+",
          "errorPercent": 12.31
        },
        "da": {
          "grade": "C-",
          "errorPercent": 18.64
        },
        "nl": {
          "grade": "B",
          "errorPercent": 7.66
        },
        "en": {
          "grade": "A-",
          "errorPercent": 4.83
        },
        "et": {
          "grade": "C-",
          "errorPercent": 17.96
        },
        "fi": {
          "grade": "C",
          "errorPercent": 13.3
        },
        "fr": {
          "grade": "B+",
          "errorPercent": 5.3
        },
        "de": {
          "grade": "B+",
          "errorPercent": 5.24
        },
        "el": {
          "grade": "F",
          "errorPercent": 35.33
        },
        "hu": {
          "grade": "C-",
          "errorPercent": 16.06
        },
        "it": {
          "grade": "A+",
          "errorPercent": 3.02
        },
        "lv": {
          "grade": "D",
          "errorPercent": 23.77
        },
        "lt": {
          "grade": "D",
          "errorPercent": 22.2
        },
        "mt": {
          "grade": "D",
          "errorPercent": 20.63
        },
        "pl": {
          "grade": "B",
          "errorPercent": 7.37
        },
        "pt": {
          "grade": "A-",
          "errorPercent": 4.96
        },
        "ro": {
          "grade": "C",
          "errorPercent": 12.62
        },
        "ru": {
          "grade": "B",
          "errorPercent": 6.54
        },
        "sk": {
          "grade": "C+",
          "errorPercent": 10.19
        },
        "sl": {
          "grade": "D",
          "errorPercent": 24.3
        },
        "es": {
          "grade": "A",
          "errorPercent": 3.65
        },
        "sv": {
          "grade": "C",
          "errorPercent": 15.25
        },
        "uk": {
          "grade": "B",
          "errorPercent": 6.84
        }
      },
      "secondsPer30s": {
        "cpu": 2.1969974368363236,
        "accelerated": 1.196888090963495
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/Qwen3-ASR-0.6B-gguf",
    "revision": "e4e16599b900eb0cb36e524514756bb92eb092b7",
    "name": "Qwen3-ASR 0.6B",
    "description": "Best for Chinese, Cantonese, and Asian languages with English",
    "filename": "Qwen3-ASR-0.6B-Q8_0.gguf",
    "size": 850423456,
    "sha256": "f081b2d5e23bd669d92cc331d722a8a0681943b8e6f34b48996fd5c319b5acd8",
    "license": "apache-2.0",
    "languages": [
      "zh",
      "en",
      "yue",
      "ar",
      "de",
      "fr",
      "es",
      "pt",
      "id",
      "it",
      "ko",
      "ru",
      "th",
      "vi",
      "ja",
      "tr",
      "hi",
      "ms",
      "nl",
      "sv",
      "da",
      "fi",
      "pl",
      "cs",
      "fil",
      "fa",
      "el",
      "ro",
      "hu",
      "mk"
    ],
    "benchmark": {
      "accuracy": {
        "zh": {
          "grade": "B",
          "errorPercent": 7.57
        },
        "en": {
          "grade": "A-",
          "errorPercent": 4.23
        },
        "yue": {
          "grade": "B",
          "errorPercent": 7.91
        },
        "ar": {
          "grade": "D",
          "errorPercent": 24.51
        },
        "de": {
          "grade": "B",
          "errorPercent": 6.8
        },
        "fr": {
          "grade": "B",
          "errorPercent": 7.76
        },
        "es": {
          "grade": "A-",
          "errorPercent": 4.88
        },
        "pt": {
          "grade": "B",
          "errorPercent": 6.57
        },
        "id": {
          "grade": "B-",
          "errorPercent": 8.49
        },
        "it": {
          "grade": "B+",
          "errorPercent": 5.19
        },
        "ko": {
          "grade": "B+",
          "errorPercent": 5.82
        },
        "ru": {
          "grade": "C+",
          "errorPercent": 10.3
        },
        "th": {
          "grade": "B-",
          "errorPercent": 8.81
        },
        "vi": {
          "grade": "B-",
          "errorPercent": 9.32
        },
        "ja": {
          "grade": "B-",
          "errorPercent": 8.61
        },
        "tr": {
          "grade": "C-",
          "errorPercent": 16.74
        },
        "hi": {
          "grade": "C",
          "errorPercent": 12.68
        },
        "ms": {
          "grade": "C-",
          "errorPercent": 17.18
        },
        "nl": {
          "grade": "C",
          "errorPercent": 13.9
        },
        "sv": {
          "grade": "F",
          "errorPercent": 35.72
        },
        "da": {
          "grade": "F",
          "errorPercent": 36.07
        },
        "fi": {
          "grade": "F",
          "errorPercent": 46.49
        },
        "pl": {
          "grade": "D",
          "errorPercent": 25.06
        },
        "cs": {
          "grade": "F",
          "errorPercent": 44.5
        },
        "fil": {
          "grade": "F",
          "errorPercent": 35.43
        },
        "fa": {
          "grade": "F",
          "errorPercent": 50.3
        },
        "el": {
          "grade": "F",
          "errorPercent": 49.12
        },
        "ro": {
          "grade": "F",
          "errorPercent": 40.65
        },
        "hu": {
          "grade": "F",
          "errorPercent": 56.24
        },
        "mk": {
          "grade": "F",
          "errorPercent": 35.09
        }
      },
      "secondsPer30s": {
        "cpu": 5.665722379603399,
        "accelerated": 3.091190108191654
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/canary-1b-v2-gguf",
    "revision": "58d13c2c0102229aad45f7e19a77ddc42b41dd9a",
    "name": "Canary 1B v2",
    "description": "Most accurate small model for European languages",
    "filename": "canary-1b-v2-Q8_0.gguf",
    "size": 1144290016,
    "sha256": "224f83d1bc487b3303b495a7d6874912fdece93de19d1a04b550829c30a5d289",
    "license": "cc-by-4.0",
    "languages": [
      "bg",
      "hr",
      "cs",
      "da",
      "nl",
      "en",
      "et",
      "fi",
      "fr",
      "de",
      "el",
      "hu",
      "it",
      "lv",
      "lt",
      "mt",
      "pl",
      "pt",
      "ro",
      "sk",
      "sl",
      "es",
      "sv",
      "ru",
      "uk"
    ],
    "benchmark": {
      "accuracy": {
        "bg": {
          "grade": "B-",
          "errorPercent": 9.22
        },
        "hr": {
          "grade": "B-",
          "errorPercent": 8.4
        },
        "cs": {
          "grade": "B-",
          "errorPercent": 8.56
        },
        "da": {
          "grade": "C+",
          "errorPercent": 11.34
        },
        "nl": {
          "grade": "B+",
          "errorPercent": 6.28
        },
        "en": {
          "grade": "A-",
          "errorPercent": 4.47
        },
        "et": {
          "grade": "C",
          "errorPercent": 12.72
        },
        "fi": {
          "grade": "B-",
          "errorPercent": 8.86
        },
        "fr": {
          "grade": "B+",
          "errorPercent": 5.09
        },
        "de": {
          "grade": "A-",
          "errorPercent": 4.46
        },
        "el": {
          "grade": "D",
          "errorPercent": 26.02
        },
        "hu": {
          "grade": "C",
          "errorPercent": 13.06
        },
        "it": {
          "grade": "A+",
          "errorPercent": 3.1
        },
        "lv": {
          "grade": "C+",
          "errorPercent": 10.41
        },
        "lt": {
          "grade": "C",
          "errorPercent": 13.45
        },
        "mt": {
          "grade": "C-",
          "errorPercent": 19.75
        },
        "pl": {
          "grade": "B",
          "errorPercent": 6.88
        },
        "pt": {
          "grade": "A-",
          "errorPercent": 4.5
        },
        "ro": {
          "grade": "B",
          "errorPercent": 6.87
        },
        "sk": {
          "grade": "B",
          "errorPercent": 6.84
        },
        "sl": {
          "grade": "C",
          "errorPercent": 12.76
        },
        "es": {
          "grade": "A+",
          "errorPercent": 3.1
        },
        "sv": {
          "grade": "B-",
          "errorPercent": 9.74
        },
        "ru": {
          "grade": "B",
          "errorPercent": 7.83
        },
        "uk": {
          "grade": "C+",
          "errorPercent": 10.58
        }
      },
      "secondsPer30s": {
        "cpu": 3.603603603603604,
        "accelerated": 2.1231422505307855
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": false,
    "supportsTranslation": true
  },
  {
    "id": "handy-computer/granite-speech-5.0-470m-turboctc-gguf",
    "revision": "2b0b44d0d6c8b94a2e4f04a2cf3ec6a5c054463b",
    "name": "Granite Speech 5.0 470M TurboCTC",
    "description": "Extremely fast English transcription, best on GPU",
    "filename": "granite-speech-5.0-470m-turboctc-Q8_0.gguf",
    "size": 505606496,
    "sha256": "0408fe0b33be19af5be423d8ba6b43768608b6f065e1ac97b78c84b55c140738",
    "license": "apache-2.0",
    "languages": [
      "en"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "A-",
          "errorPercent": 4.61
        }
      },
      "secondsPer30s": {
        "cpu": 1.7401392111368912,
        "accelerated": 1.312048983162038
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": false,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/SenseVoiceSmall-gguf",
    "revision": "4a08b8e900b38a977e32eb08d5d0697d6e72ba04",
    "name": "SenseVoice Small",
    "description": "Instant Mandarin, Japanese, Korean on any machine. Weak Cantonese",
    "filename": "SenseVoiceSmall-Q8_0.gguf",
    "size": 252684608,
    "sha256": "6c759ee4c9748c9b3f7a5a60ca74f0f7e685fb9d45d1378fce7cfd62f59adf29",
    "license": "other",
    "languages": [
      "zh",
      "yue",
      "en",
      "ja",
      "ko"
    ],
    "benchmark": {
      "accuracy": {
        "zh": {
          "grade": "C+",
          "errorPercent": 10.12
        },
        "yue": {
          "grade": "F",
          "errorPercent": 37.44
        },
        "en": {
          "grade": "B",
          "errorPercent": 7.14
        },
        "ja": {
          "grade": "B",
          "errorPercent": 7.63
        },
        "ko": {
          "grade": "B-",
          "errorPercent": 8.27
        }
      },
      "secondsPer30s": {
        "cpu": 1.5201418799087916,
        "accelerated": 1.0834236186348862
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/whisper-small-gguf",
    "revision": "c0214bd34be9296695486f838e0142f900803159",
    "name": "Whisper Small",
    "description": "Wide language support in a relatively small model.",
    "filename": "whisper-small-Q8_0.gguf",
    "size": 269751136,
    "sha256": "9b9c8811bbcc82a7766f0fb0925614bdacb0923b2cc630daeac17108b655b860",
    "license": "apache-2.0",
    "languages": [
      "af",
      "am",
      "ar",
      "as",
      "az",
      "ba",
      "be",
      "bg",
      "bn",
      "bo",
      "br",
      "bs",
      "ca",
      "cs",
      "cy",
      "da",
      "de",
      "el",
      "en",
      "es",
      "et",
      "eu",
      "fa",
      "fi",
      "fo",
      "fr",
      "gl",
      "gu",
      "haw",
      "ha",
      "he",
      "hi",
      "hr",
      "ht",
      "hu",
      "hy",
      "id",
      "is",
      "it",
      "ja",
      "jw",
      "ka",
      "kk",
      "km",
      "kn",
      "ko",
      "la",
      "lb",
      "ln",
      "lo",
      "lt",
      "lv",
      "mg",
      "mi",
      "mk",
      "ml",
      "mn",
      "mr",
      "ms",
      "mt",
      "my",
      "ne",
      "nl",
      "nn",
      "no",
      "oc",
      "pa",
      "pl",
      "ps",
      "pt",
      "ro",
      "ru",
      "sa",
      "sd",
      "si",
      "sk",
      "sl",
      "sn",
      "so",
      "sq",
      "sr",
      "su",
      "sv",
      "sw",
      "ta",
      "te",
      "tg",
      "th",
      "tk",
      "tl",
      "tr",
      "tt",
      "uk",
      "ur",
      "uz",
      "vi",
      "yi",
      "yo",
      "zh"
    ],
    "benchmark": {
      "accuracy": {
        "af": {
          "grade": "F",
          "errorPercent": 62.2
        },
        "am": {
          "grade": "F",
          "errorPercent": 128.3
        },
        "ar": {
          "grade": "F",
          "errorPercent": 32.15
        },
        "as": {
          "grade": "F",
          "errorPercent": 104.15
        },
        "az": {
          "grade": "F",
          "errorPercent": 51.64
        },
        "be": {
          "grade": "F",
          "errorPercent": 76.85
        },
        "bg": {
          "grade": "F",
          "errorPercent": 40.39
        },
        "bn": {
          "grade": "F",
          "errorPercent": 103.04
        },
        "bs": {
          "grade": "F",
          "errorPercent": 42.35
        },
        "ca": {
          "grade": "C",
          "errorPercent": 14.19
        },
        "cs": {
          "grade": "F",
          "errorPercent": 40.57
        },
        "cy": {
          "grade": "F",
          "errorPercent": 64.47
        },
        "da": {
          "grade": "F",
          "errorPercent": 35.52
        },
        "de": {
          "grade": "B-",
          "errorPercent": 9.86
        },
        "el": {
          "grade": "F",
          "errorPercent": 33.98
        },
        "en": {
          "grade": "B",
          "errorPercent": 6.51
        },
        "es": {
          "grade": "B+",
          "errorPercent": 5.92
        },
        "et": {
          "grade": "F",
          "errorPercent": 54.79
        },
        "fa": {
          "grade": "F",
          "errorPercent": 58.44
        },
        "fi": {
          "grade": "D",
          "errorPercent": 26.48
        },
        "fr": {
          "grade": "C",
          "errorPercent": 13.3
        },
        "gl": {
          "grade": "F",
          "errorPercent": 32.72
        },
        "gu": {
          "grade": "F",
          "errorPercent": 104.02
        },
        "ha": {
          "grade": "F",
          "errorPercent": 94.21
        },
        "he": {
          "grade": "F",
          "errorPercent": 46.06
        },
        "hi": {
          "grade": "F",
          "errorPercent": 42.05
        },
        "hr": {
          "grade": "F",
          "errorPercent": 36.05
        },
        "hu": {
          "grade": "F",
          "errorPercent": 42.39
        },
        "hy": {
          "grade": "F",
          "errorPercent": 87.84
        },
        "id": {
          "grade": "C-",
          "errorPercent": 18.02
        },
        "is": {
          "grade": "F",
          "errorPercent": 74.54
        },
        "it": {
          "grade": "B-",
          "errorPercent": 7.97
        },
        "ja": {
          "grade": "C",
          "errorPercent": 12.81
        },
        "jw": {
          "grade": "F",
          "errorPercent": 94.42
        },
        "ka": {
          "grade": "F",
          "errorPercent": 130.64
        },
        "kk": {
          "grade": "F",
          "errorPercent": 73.54
        },
        "km": {
          "grade": "F",
          "errorPercent": 116.96
        },
        "kn": {
          "grade": "F",
          "errorPercent": 99.65
        },
        "ko": {
          "grade": "B",
          "errorPercent": 7.7
        },
        "lb": {
          "grade": "F",
          "errorPercent": 110.02
        },
        "ln": {
          "grade": "F",
          "errorPercent": 98.65
        },
        "lo": {
          "grade": "F",
          "errorPercent": 101.52
        },
        "lt": {
          "grade": "F",
          "errorPercent": 70.21
        },
        "lv": {
          "grade": "F",
          "errorPercent": 57.42
        },
        "mi": {
          "grade": "F",
          "errorPercent": 62.82
        },
        "mk": {
          "grade": "F",
          "errorPercent": 41.53
        },
        "ml": {
          "grade": "F",
          "errorPercent": 100.35
        },
        "mn": {
          "grade": "F",
          "errorPercent": 142.37
        },
        "mr": {
          "grade": "F",
          "errorPercent": 63.66
        },
        "ms": {
          "grade": "D",
          "errorPercent": 21.48
        },
        "mt": {
          "grade": "F",
          "errorPercent": 97.32
        },
        "my": {
          "grade": "F",
          "errorPercent": 132.91
        },
        "ne": {
          "grade": "F",
          "errorPercent": 70.48
        },
        "nl": {
          "grade": "C-",
          "errorPercent": 18.48
        },
        "no": {
          "grade": "D",
          "errorPercent": 25.53
        },
        "oc": {
          "grade": "F",
          "errorPercent": 90.43
        },
        "pa": {
          "grade": "F",
          "errorPercent": 101.31
        },
        "pl": {
          "grade": "C-",
          "errorPercent": 16.82
        },
        "ps": {
          "grade": "F",
          "errorPercent": 93.61
        },
        "pt": {
          "grade": "B",
          "errorPercent": 7.65
        },
        "ro": {
          "grade": "F",
          "errorPercent": 33.88
        },
        "ru": {
          "grade": "C+",
          "errorPercent": 11.9
        },
        "sd": {
          "grade": "F",
          "errorPercent": 112.24
        },
        "sk": {
          "grade": "F",
          "errorPercent": 36.05
        },
        "sl": {
          "grade": "F",
          "errorPercent": 52.7
        },
        "sn": {
          "grade": "F",
          "errorPercent": 132.9
        },
        "so": {
          "grade": "F",
          "errorPercent": 103.39
        },
        "sr": {
          "grade": "F",
          "errorPercent": 44.91
        },
        "sv": {
          "grade": "D",
          "errorPercent": 23.1
        },
        "sw": {
          "grade": "F",
          "errorPercent": 76.22
        },
        "ta": {
          "grade": "F",
          "errorPercent": 35.35
        },
        "te": {
          "grade": "F",
          "errorPercent": 102.23
        },
        "tg": {
          "grade": "F",
          "errorPercent": 86.78
        },
        "th": {
          "grade": "D",
          "errorPercent": 22.55
        },
        "tl": {
          "grade": "D",
          "errorPercent": 28.52
        },
        "tr": {
          "grade": "C-",
          "errorPercent": 15.95
        },
        "uk": {
          "grade": "D",
          "errorPercent": 20.42
        },
        "ur": {
          "grade": "F",
          "errorPercent": 39.75
        },
        "uz": {
          "grade": "F",
          "errorPercent": 114.92
        },
        "vi": {
          "grade": "D",
          "errorPercent": 22.47
        },
        "yo": {
          "grade": "F",
          "errorPercent": 118.5
        },
        "zh": {
          "grade": "D",
          "errorPercent": 23.06
        }
      },
      "secondsPer30s": {
        "cpu": 5.1194539249146755,
        "accelerated": 2.5651988029072252
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": true
  },
  {
    "id": "handy-computer/whisper-large-v3-turbo-gguf",
    "revision": "18ada752005f5fddef499256f9a458d0b37a203a",
    "name": "Whisper Large v3 Turbo",
    "description": "Accurate in many languages. Slow without a GPU",
    "filename": "whisper-large-v3-turbo-Q8_0.gguf",
    "size": 886381728,
    "sha256": "257aa7ec9121c22c167d5e2c49e3e76b4ba0e6e27ebc13074eba0a80f8190220",
    "license": "mit",
    "languages": [
      "af",
      "am",
      "ar",
      "as",
      "az",
      "ba",
      "be",
      "bg",
      "bn",
      "bo",
      "br",
      "bs",
      "ca",
      "cs",
      "cy",
      "da",
      "de",
      "el",
      "en",
      "es",
      "et",
      "eu",
      "fa",
      "fi",
      "fo",
      "fr",
      "gl",
      "gu",
      "haw",
      "ha",
      "he",
      "hi",
      "hr",
      "ht",
      "hu",
      "hy",
      "id",
      "is",
      "it",
      "ja",
      "jw",
      "ka",
      "kk",
      "km",
      "kn",
      "ko",
      "la",
      "lb",
      "ln",
      "lo",
      "lt",
      "lv",
      "mg",
      "mi",
      "mk",
      "ml",
      "mn",
      "mr",
      "ms",
      "mt",
      "my",
      "ne",
      "nl",
      "nn",
      "no",
      "oc",
      "pa",
      "pl",
      "ps",
      "pt",
      "ro",
      "ru",
      "sa",
      "sd",
      "si",
      "sk",
      "sl",
      "sn",
      "so",
      "sq",
      "sr",
      "su",
      "sv",
      "sw",
      "ta",
      "te",
      "tg",
      "th",
      "tk",
      "tl",
      "tr",
      "tt",
      "uk",
      "ur",
      "uz",
      "vi",
      "yi",
      "yo",
      "yue",
      "zh"
    ],
    "benchmark": {
      "accuracy": {
        "af": {
          "grade": "F",
          "errorPercent": 36.06
        },
        "am": {
          "grade": "F",
          "errorPercent": 146.29
        },
        "ar": {
          "grade": "C",
          "errorPercent": 15.48
        },
        "as": {
          "grade": "F",
          "errorPercent": 101.22
        },
        "az": {
          "grade": "D",
          "errorPercent": 23.15
        },
        "be": {
          "grade": "F",
          "errorPercent": 50.65
        },
        "bg": {
          "grade": "C",
          "errorPercent": 13.58
        },
        "bn": {
          "grade": "F",
          "errorPercent": 67.53
        },
        "bs": {
          "grade": "C",
          "errorPercent": 14.77
        },
        "ca": {
          "grade": "B+",
          "errorPercent": 5.42
        },
        "cs": {
          "grade": "C+",
          "errorPercent": 11.81
        },
        "cy": {
          "grade": "F",
          "errorPercent": 36.42
        },
        "da": {
          "grade": "C",
          "errorPercent": 13.6
        },
        "de": {
          "grade": "A-",
          "errorPercent": 4.54
        },
        "el": {
          "grade": "C",
          "errorPercent": 13.26
        },
        "en": {
          "grade": "A-",
          "errorPercent": 4.38
        },
        "es": {
          "grade": "A+",
          "errorPercent": 3.12
        },
        "et": {
          "grade": "C-",
          "errorPercent": 18.44
        },
        "fa": {
          "grade": "F",
          "errorPercent": 30.56
        },
        "fi": {
          "grade": "B-",
          "errorPercent": 8.29
        },
        "fr": {
          "grade": "B+",
          "errorPercent": 5.51
        },
        "gl": {
          "grade": "C",
          "errorPercent": 12.76
        },
        "gu": {
          "grade": "F",
          "errorPercent": 78.95
        },
        "ha": {
          "grade": "F",
          "errorPercent": 97.24
        },
        "he": {
          "grade": "D",
          "errorPercent": 29.71
        },
        "hi": {
          "grade": "C-",
          "errorPercent": 18.85
        },
        "hr": {
          "grade": "C+",
          "errorPercent": 12.54
        },
        "hu": {
          "grade": "C",
          "errorPercent": 15.07
        },
        "hy": {
          "grade": "F",
          "errorPercent": 45.62
        },
        "id": {
          "grade": "B",
          "errorPercent": 7.2
        },
        "is": {
          "grade": "D",
          "errorPercent": 21.39
        },
        "it": {
          "grade": "A+",
          "errorPercent": 2.77
        },
        "ja": {
          "grade": "A-",
          "errorPercent": 4.82
        },
        "jw": {
          "grade": "F",
          "errorPercent": 53.8
        },
        "ka": {
          "grade": "F",
          "errorPercent": 109.21
        },
        "kk": {
          "grade": "D",
          "errorPercent": 21.27
        },
        "km": {
          "grade": "F",
          "errorPercent": 95.2
        },
        "kn": {
          "grade": "F",
          "errorPercent": 32.57
        },
        "ko": {
          "grade": "B+",
          "errorPercent": 5.24
        },
        "lb": {
          "grade": "F",
          "errorPercent": 87.21
        },
        "ln": {
          "grade": "F",
          "errorPercent": 75.39
        },
        "lo": {
          "grade": "F",
          "errorPercent": 115.41
        },
        "lt": {
          "grade": "D",
          "errorPercent": 25.11
        },
        "lv": {
          "grade": "C-",
          "errorPercent": 19.53
        },
        "mi": {
          "grade": "F",
          "errorPercent": 48.91
        },
        "mk": {
          "grade": "C-",
          "errorPercent": 17.85
        },
        "ml": {
          "grade": "F",
          "errorPercent": 98.75
        },
        "mn": {
          "grade": "F",
          "errorPercent": 101.49
        },
        "mr": {
          "grade": "F",
          "errorPercent": 36.12
        },
        "ms": {
          "grade": "B-",
          "errorPercent": 8.64
        },
        "mt": {
          "grade": "F",
          "errorPercent": 70.92
        },
        "my": {
          "grade": "F",
          "errorPercent": 121.67
        },
        "ne": {
          "grade": "F",
          "errorPercent": 43.15
        },
        "nl": {
          "grade": "B+",
          "errorPercent": 5.98
        },
        "no": {
          "grade": "B-",
          "errorPercent": 9.1
        },
        "oc": {
          "grade": "F",
          "errorPercent": 70.94
        },
        "pa": {
          "grade": "F",
          "errorPercent": 99.53
        },
        "pl": {
          "grade": "B+",
          "errorPercent": 5.81
        },
        "ps": {
          "grade": "F",
          "errorPercent": 91.81
        },
        "pt": {
          "grade": "A-",
          "errorPercent": 4.17
        },
        "ro": {
          "grade": "C+",
          "errorPercent": 10.9
        },
        "ru": {
          "grade": "B+",
          "errorPercent": 5.93
        },
        "sd": {
          "grade": "F",
          "errorPercent": 122.1
        },
        "sk": {
          "grade": "C+",
          "errorPercent": 10.21
        },
        "sl": {
          "grade": "D",
          "errorPercent": 20.56
        },
        "sn": {
          "grade": "F",
          "errorPercent": 110.94
        },
        "so": {
          "grade": "F",
          "errorPercent": 101.29
        },
        "sr": {
          "grade": "F",
          "errorPercent": 32.36
        },
        "sv": {
          "grade": "B-",
          "errorPercent": 8.72
        },
        "sw": {
          "grade": "F",
          "errorPercent": 33.96
        },
        "ta": {
          "grade": "D",
          "errorPercent": 27.41
        },
        "te": {
          "grade": "F",
          "errorPercent": 63.03
        },
        "tg": {
          "grade": "F",
          "errorPercent": 106.06
        },
        "th": {
          "grade": "C",
          "errorPercent": 13.15
        },
        "tl": {
          "grade": "C+",
          "errorPercent": 12.08
        },
        "tr": {
          "grade": "B",
          "errorPercent": 6.97
        },
        "uk": {
          "grade": "B",
          "errorPercent": 7.31
        },
        "ur": {
          "grade": "D",
          "errorPercent": 23.19
        },
        "uz": {
          "grade": "F",
          "errorPercent": 102.52
        },
        "vi": {
          "grade": "B-",
          "errorPercent": 9.48
        },
        "yo": {
          "grade": "F",
          "errorPercent": 99.38
        },
        "yue": {
          "grade": "F",
          "errorPercent": 34.62
        },
        "zh": {
          "grade": "B-",
          "errorPercent": 8.5
        }
      },
      "secondsPer30s": {
        "cpu": 20.97902097902098,
        "accelerated": 9.693053311793214
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/whisper-large-v3-gguf",
    "revision": "e3e29bee6389c7da4a141406f07bb80ddac5337c",
    "name": "Whisper Large v3",
    "description": "Most languages at usable accuracy. Best on Apple Silicon or a GPU.",
    "filename": "whisper-large-v3-Q8_0.gguf",
    "size": 1668741440,
    "sha256": "2fa1a5f179f8a511a53e2108db270aa4af3ce08cd976af4180e2854666bb4ba3",
    "license": "apache-2.0",
    "languages": [
      "af",
      "am",
      "ar",
      "as",
      "az",
      "ba",
      "be",
      "bg",
      "bn",
      "bo",
      "br",
      "bs",
      "ca",
      "cs",
      "cy",
      "da",
      "de",
      "el",
      "en",
      "es",
      "et",
      "eu",
      "fa",
      "fi",
      "fo",
      "fr",
      "gl",
      "gu",
      "haw",
      "ha",
      "he",
      "hi",
      "hr",
      "ht",
      "hu",
      "hy",
      "id",
      "is",
      "it",
      "ja",
      "jw",
      "ka",
      "kk",
      "km",
      "kn",
      "ko",
      "la",
      "lb",
      "ln",
      "lo",
      "lt",
      "lv",
      "mg",
      "mi",
      "mk",
      "ml",
      "mn",
      "mr",
      "ms",
      "mt",
      "my",
      "ne",
      "nl",
      "nn",
      "no",
      "oc",
      "pa",
      "pl",
      "ps",
      "pt",
      "ro",
      "ru",
      "sa",
      "sd",
      "si",
      "sk",
      "sl",
      "sn",
      "so",
      "sq",
      "sr",
      "su",
      "sv",
      "sw",
      "ta",
      "te",
      "tg",
      "th",
      "tk",
      "tl",
      "tr",
      "tt",
      "uk",
      "ur",
      "uz",
      "vi",
      "yi",
      "yo",
      "yue",
      "zh"
    ],
    "benchmark": {
      "accuracy": {
        "af": {
          "grade": "F",
          "errorPercent": 32.43
        },
        "am": {
          "grade": "F",
          "errorPercent": 132.7
        },
        "ar": {
          "grade": "C",
          "errorPercent": 14.92
        },
        "as": {
          "grade": "F",
          "errorPercent": 104.77
        },
        "az": {
          "grade": "D",
          "errorPercent": 21.1
        },
        "be": {
          "grade": "F",
          "errorPercent": 43.78
        },
        "bg": {
          "grade": "C",
          "errorPercent": 12.82
        },
        "bn": {
          "grade": "F",
          "errorPercent": 55.03
        },
        "bs": {
          "grade": "C",
          "errorPercent": 13.5
        },
        "ca": {
          "grade": "A-",
          "errorPercent": 4.97
        },
        "cs": {
          "grade": "C+",
          "errorPercent": 10.5
        },
        "cy": {
          "grade": "F",
          "errorPercent": 30.67
        },
        "da": {
          "grade": "C+",
          "errorPercent": 12.48
        },
        "de": {
          "grade": "A-",
          "errorPercent": 4.13
        },
        "el": {
          "grade": "C+",
          "errorPercent": 11.53
        },
        "en": {
          "grade": "A-",
          "errorPercent": 4.03
        },
        "es": {
          "grade": "A+",
          "errorPercent": 2.7
        },
        "et": {
          "grade": "C-",
          "errorPercent": 18.3
        },
        "fa": {
          "grade": "F",
          "errorPercent": 30.11
        },
        "fi": {
          "grade": "B",
          "errorPercent": 7.73
        },
        "fr": {
          "grade": "B+",
          "errorPercent": 5.39
        },
        "gl": {
          "grade": "C",
          "errorPercent": 13.27
        },
        "gu": {
          "grade": "F",
          "errorPercent": 66.38
        },
        "ha": {
          "grade": "F",
          "errorPercent": 85.65
        },
        "he": {
          "grade": "D",
          "errorPercent": 26.73
        },
        "hi": {
          "grade": "C-",
          "errorPercent": 17.06
        },
        "hr": {
          "grade": "C+",
          "errorPercent": 10.94
        },
        "hu": {
          "grade": "C",
          "errorPercent": 13.4
        },
        "hy": {
          "grade": "F",
          "errorPercent": 43.64
        },
        "id": {
          "grade": "B+",
          "errorPercent": 6.08
        },
        "is": {
          "grade": "F",
          "errorPercent": 31.85
        },
        "it": {
          "grade": "A+",
          "errorPercent": 2.54
        },
        "ja": {
          "grade": "A-",
          "errorPercent": 4.81
        },
        "jw": {
          "grade": "F",
          "errorPercent": 64.72
        },
        "ka": {
          "grade": "F",
          "errorPercent": 93.97
        },
        "kk": {
          "grade": "F",
          "errorPercent": 33.07
        },
        "km": {
          "grade": "F",
          "errorPercent": 101.09
        },
        "kn": {
          "grade": "F",
          "errorPercent": 31.99
        },
        "ko": {
          "grade": "A-",
          "errorPercent": 4.89
        },
        "lb": {
          "grade": "F",
          "errorPercent": 85.67
        },
        "ln": {
          "grade": "F",
          "errorPercent": 72.22
        },
        "lo": {
          "grade": "F",
          "errorPercent": 100.28
        },
        "lt": {
          "grade": "D",
          "errorPercent": 24.55
        },
        "lv": {
          "grade": "C-",
          "errorPercent": 19.21
        },
        "mi": {
          "grade": "F",
          "errorPercent": 38.78
        },
        "mk": {
          "grade": "C",
          "errorPercent": 15.09
        },
        "ml": {
          "grade": "F",
          "errorPercent": 100.17
        },
        "mn": {
          "grade": "F",
          "errorPercent": 85.6
        },
        "mr": {
          "grade": "F",
          "errorPercent": 34.3
        },
        "ms": {
          "grade": "B",
          "errorPercent": 7.59
        },
        "mt": {
          "grade": "F",
          "errorPercent": 68.79
        },
        "my": {
          "grade": "F",
          "errorPercent": 143.39
        },
        "ne": {
          "grade": "F",
          "errorPercent": 40.44
        },
        "nl": {
          "grade": "B+",
          "errorPercent": 5.42
        },
        "no": {
          "grade": "B-",
          "errorPercent": 8.19
        },
        "oc": {
          "grade": "F",
          "errorPercent": 69.15
        },
        "pa": {
          "grade": "F",
          "errorPercent": 57.39
        },
        "pl": {
          "grade": "A-",
          "errorPercent": 4.69
        },
        "ps": {
          "grade": "F",
          "errorPercent": 89.14
        },
        "pt": {
          "grade": "A",
          "errorPercent": 3.88
        },
        "ro": {
          "grade": "B-",
          "errorPercent": 9.2
        },
        "ru": {
          "grade": "A-",
          "errorPercent": 4.96
        },
        "sd": {
          "grade": "F",
          "errorPercent": 184.2
        },
        "sk": {
          "grade": "B-",
          "errorPercent": 9.25
        },
        "sl": {
          "grade": "C-",
          "errorPercent": 19.15
        },
        "sn": {
          "grade": "F",
          "errorPercent": 115.38
        },
        "so": {
          "grade": "F",
          "errorPercent": 91.1
        },
        "sr": {
          "grade": "D",
          "errorPercent": 28.49
        },
        "sv": {
          "grade": "B",
          "errorPercent": 7.8
        },
        "sw": {
          "grade": "F",
          "errorPercent": 34.57
        },
        "ta": {
          "grade": "D",
          "errorPercent": 20.04
        },
        "te": {
          "grade": "F",
          "errorPercent": 65.84
        },
        "tg": {
          "grade": "F",
          "errorPercent": 80.86
        },
        "th": {
          "grade": "B-",
          "errorPercent": 8.78
        },
        "tl": {
          "grade": "C+",
          "errorPercent": 11.82
        },
        "tr": {
          "grade": "B",
          "errorPercent": 6.51
        },
        "uk": {
          "grade": "B+",
          "errorPercent": 6.28
        },
        "ur": {
          "grade": "D",
          "errorPercent": 21.75
        },
        "uz": {
          "grade": "F",
          "errorPercent": 86.28
        },
        "vi": {
          "grade": "B-",
          "errorPercent": 8.74
        },
        "yo": {
          "grade": "F",
          "errorPercent": 97.26
        },
        "yue": {
          "grade": "D",
          "errorPercent": 22.06
        },
        "zh": {
          "grade": "B-",
          "errorPercent": 7.98
        }
      },
      "secondsPer30s": {
        "cpu": 30.927835051546392,
        "accelerated": 15.037593984962406
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": true
  },
  {
    "id": "handy-computer/gigaam-v4-e2e-rnnt-gguf",
    "revision": "442d9ac7b0e71f6db48ad8021600a51bf48509c8",
    "name": "GigaAM v4 E2E-RNN-T",
    "description": "GigaAM v4 E2E-RNN-T speech-to-text.",
    "filename": "gigaam-v4-e2e-rnnt-Q8_0.gguf",
    "size": 255076352,
    "sha256": "debd6179b9948beba5c60c0944285e577f732610dd50dee1233884e4b46e3e29",
    "license": "mit",
    "languages": [
      "ru",
      "en"
    ],
    "benchmark": {
      "accuracy": {
        "ru": {
          "grade": "A-",
          "errorPercent": 4.36
        },
        "en": {
          "grade": "A-",
          "errorPercent": 4.92
        }
      },
      "secondsPer30s": {
        "cpu": 1.1175265412553548,
        "accelerated": 0.8807985907222547
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": false,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/moonshine-streaming-medium-gguf",
    "revision": "c722a9455a40a1844c3d25267dc84eff61d8dd84",
    "name": "Moonshine Streaming Medium",
    "description": "Moonshine Streaming Medium speech-to-text.",
    "filename": "moonshine-streaming-medium-Q8_0.gguf",
    "size": 295793568,
    "sha256": "f7c9564249b508f6012927ec4f9e536087da53a7047f858ca9975bea5f75299e",
    "license": "mit",
    "languages": [
      "en"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "B",
          "errorPercent": 7.87
        }
      },
      "secondsPer30s": {
        "cpu": 3.103983445421625,
        "accelerated": 2.100840336134454
      }
    },
    "recommended": false,
    "supportsStreaming": true,
    "supportsLanguageDetection": false,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/moonshine-streaming-small-gguf",
    "revision": "41444173ed8210852a883e046fadcfba3e7bfbae",
    "name": "Moonshine Streaming Small",
    "description": "Moonshine Streaming Small speech-to-text.",
    "filename": "moonshine-streaming-small-Q8_0.gguf",
    "size": 198506848,
    "sha256": "d03670f69629b649085d0f44a63d97668b4119117cc9611a4e4ad94341713dfc",
    "license": "mit",
    "languages": [
      "en"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "B-",
          "errorPercent": 8.55
        }
      },
      "secondsPer30s": {
        "cpu": 2.2164758034724787,
        "accelerated": 1.3780431786862655
      }
    },
    "recommended": false,
    "supportsStreaming": true,
    "supportsLanguageDetection": false,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/moonshine-streaming-tiny-gguf",
    "revision": "85ddff612fa3a2cf40b2f745abcfa90ef82f293b",
    "name": "Moonshine Streaming Tiny",
    "description": "Moonshine Streaming Tiny speech-to-text.",
    "filename": "moonshine-streaming-tiny-Q8_0.gguf",
    "size": 50462816,
    "sha256": "930e4622ad3a24158b91406c30c977fa6a26b34cb32d6ac3e57cfb23383a869e",
    "license": "mit",
    "languages": [
      "en"
    ],
    "benchmark": {
      "accuracy": {
        "en": {
          "grade": "C-",
          "errorPercent": 18.18
        }
      },
      "secondsPer30s": {
        "cpu": 0.5331437711036076,
        "accelerated": 0.5071851225697379
      }
    },
    "recommended": false,
    "supportsStreaming": true,
    "supportsLanguageDetection": false,
    "supportsTranslation": false
  },
  {
    "id": "handy-computer/whisper-base-gguf",
    "revision": "e0f69524f648720eca44c024d1d0dbb7027d1fa0",
    "name": "Whisper Base",
    "description": "Whisper Base speech-to-text.",
    "filename": "whisper-base-Q8_0.gguf",
    "size": 84962880,
    "sha256": "81c069428bc8a24551a8169cf31cf09bcfd9d4cf50389ae281323c9aa9648c81",
    "license": "apache-2.0",
    "languages": [
      "af",
      "am",
      "ar",
      "as",
      "az",
      "ba",
      "be",
      "bg",
      "bn",
      "bo",
      "br",
      "bs",
      "ca",
      "cs",
      "cy",
      "da",
      "de",
      "el",
      "en",
      "es",
      "et",
      "eu",
      "fa",
      "fi",
      "fo",
      "fr",
      "gl",
      "gu",
      "haw",
      "ha",
      "he",
      "hi",
      "hr",
      "ht",
      "hu",
      "hy",
      "id",
      "is",
      "it",
      "ja",
      "jw",
      "ka",
      "kk",
      "km",
      "kn",
      "ko",
      "la",
      "lb",
      "ln",
      "lo",
      "lt",
      "lv",
      "mg",
      "mi",
      "mk",
      "ml",
      "mn",
      "mr",
      "ms",
      "mt",
      "my",
      "ne",
      "nl",
      "nn",
      "no",
      "oc",
      "pa",
      "pl",
      "ps",
      "pt",
      "ro",
      "ru",
      "sa",
      "sd",
      "si",
      "sk",
      "sl",
      "sn",
      "so",
      "sq",
      "sr",
      "su",
      "sv",
      "sw",
      "ta",
      "te",
      "tg",
      "th",
      "tk",
      "tl",
      "tr",
      "tt",
      "uk",
      "ur",
      "uz",
      "vi",
      "yi",
      "yo",
      "zh"
    ],
    "benchmark": {
      "accuracy": {
        "af": {
          "grade": "F",
          "errorPercent": 83.05
        },
        "am": {
          "grade": "F",
          "errorPercent": 150.97
        },
        "ar": {
          "grade": "F",
          "errorPercent": 52.74
        },
        "as": {
          "grade": "F",
          "errorPercent": 100.6
        },
        "az": {
          "grade": "F",
          "errorPercent": 81.22
        },
        "be": {
          "grade": "F",
          "errorPercent": 92.72
        },
        "bg": {
          "grade": "F",
          "errorPercent": 70.53
        },
        "bn": {
          "grade": "F",
          "errorPercent": 100.73
        },
        "bs": {
          "grade": "F",
          "errorPercent": 71.53
        },
        "ca": {
          "grade": "D",
          "errorPercent": 29.48
        },
        "cs": {
          "grade": "F",
          "errorPercent": 70.14
        },
        "cy": {
          "grade": "F",
          "errorPercent": 98.19
        },
        "da": {
          "grade": "F",
          "errorPercent": 63.85
        },
        "de": {
          "grade": "C-",
          "errorPercent": 19.69
        },
        "el": {
          "grade": "F",
          "errorPercent": 59.14
        },
        "en": {
          "grade": "B-",
          "errorPercent": 9.88
        },
        "es": {
          "grade": "C+",
          "errorPercent": 11.15
        },
        "et": {
          "grade": "F",
          "errorPercent": 81.71
        },
        "fa": {
          "grade": "F",
          "errorPercent": 87.72
        },
        "fi": {
          "grade": "F",
          "errorPercent": 49.46
        },
        "fr": {
          "grade": "D",
          "errorPercent": 27.91
        },
        "gl": {
          "grade": "F",
          "errorPercent": 50.06
        },
        "gu": {
          "grade": "F",
          "errorPercent": 100.4
        },
        "ha": {
          "grade": "F",
          "errorPercent": 108.15
        },
        "he": {
          "grade": "F",
          "errorPercent": 65.56
        },
        "hi": {
          "grade": "F",
          "errorPercent": 100.01
        },
        "hr": {
          "grade": "F",
          "errorPercent": 64.23
        },
        "hu": {
          "grade": "F",
          "errorPercent": 72.26
        },
        "hy": {
          "grade": "F",
          "errorPercent": 127.56
        },
        "id": {
          "grade": "F",
          "errorPercent": 38.02
        },
        "is": {
          "grade": "F",
          "errorPercent": 99.32
        },
        "it": {
          "grade": "C-",
          "errorPercent": 17.26
        },
        "ja": {
          "grade": "D",
          "errorPercent": 25.28
        },
        "jw": {
          "grade": "F",
          "errorPercent": 93.07
        },
        "ka": {
          "grade": "F",
          "errorPercent": 117.78
        },
        "kk": {
          "grade": "F",
          "errorPercent": 99.79
        },
        "km": {
          "grade": "F",
          "errorPercent": 134.48
        },
        "kn": {
          "grade": "F",
          "errorPercent": 102.88
        },
        "ko": {
          "grade": "C",
          "errorPercent": 12.98
        },
        "lb": {
          "grade": "F",
          "errorPercent": 107.78
        },
        "ln": {
          "grade": "F",
          "errorPercent": 102.73
        },
        "lo": {
          "grade": "F",
          "errorPercent": 104.35
        },
        "lt": {
          "grade": "F",
          "errorPercent": 91.78
        },
        "lv": {
          "grade": "F",
          "errorPercent": 84.6
        },
        "mi": {
          "grade": "F",
          "errorPercent": 81.65
        },
        "mk": {
          "grade": "F",
          "errorPercent": 63.95
        },
        "ml": {
          "grade": "F",
          "errorPercent": 102.84
        },
        "mn": {
          "grade": "F",
          "errorPercent": 124.42
        },
        "mr": {
          "grade": "F",
          "errorPercent": 100.42
        },
        "ms": {
          "grade": "F",
          "errorPercent": 40.87
        },
        "mt": {
          "grade": "F",
          "errorPercent": 103.46
        },
        "my": {
          "grade": "F",
          "errorPercent": 130.63
        },
        "ne": {
          "grade": "F",
          "errorPercent": 101.15
        },
        "nl": {
          "grade": "F",
          "errorPercent": 36.75
        },
        "no": {
          "grade": "F",
          "errorPercent": 49.26
        },
        "oc": {
          "grade": "F",
          "errorPercent": 88.62
        },
        "pa": {
          "grade": "F",
          "errorPercent": 101.13
        },
        "pl": {
          "grade": "F",
          "errorPercent": 35.68
        },
        "ps": {
          "grade": "F",
          "errorPercent": 101.19
        },
        "pt": {
          "grade": "C",
          "errorPercent": 13.91
        },
        "ro": {
          "grade": "F",
          "errorPercent": 62.16
        },
        "ru": {
          "grade": "D",
          "errorPercent": 22.92
        },
        "sd": {
          "grade": "F",
          "errorPercent": 103.23
        },
        "sk": {
          "grade": "F",
          "errorPercent": 65.77
        },
        "sl": {
          "grade": "F",
          "errorPercent": 77.9
        },
        "sn": {
          "grade": "F",
          "errorPercent": 134.76
        },
        "so": {
          "grade": "F",
          "errorPercent": 107.06
        },
        "sr": {
          "grade": "F",
          "errorPercent": 69.25
        },
        "sv": {
          "grade": "F",
          "errorPercent": 42.4
        },
        "sw": {
          "grade": "F",
          "errorPercent": 100.69
        },
        "ta": {
          "grade": "F",
          "errorPercent": 58.84
        },
        "te": {
          "grade": "F",
          "errorPercent": 101.77
        },
        "tg": {
          "grade": "F",
          "errorPercent": 108.3
        },
        "th": {
          "grade": "F",
          "errorPercent": 38.1
        },
        "tl": {
          "grade": "F",
          "errorPercent": 49.32
        },
        "tr": {
          "grade": "F",
          "errorPercent": 31.09
        },
        "uk": {
          "grade": "F",
          "errorPercent": 42.03
        },
        "ur": {
          "grade": "F",
          "errorPercent": 55.42
        },
        "uz": {
          "grade": "F",
          "errorPercent": 111.42
        },
        "vi": {
          "grade": "F",
          "errorPercent": 42.6
        },
        "yo": {
          "grade": "F",
          "errorPercent": 103.28
        },
        "zh": {
          "grade": "F",
          "errorPercent": 36.21
        }
      },
      "secondsPer30s": {
        "cpu": 1.5519917227108124,
        "accelerated": 1.033947957952783
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": true
  },
  {
    "id": "handy-computer/whisper-tiny-gguf",
    "revision": "6687f30c99641ee265df421e582354adbc8848fc",
    "name": "Whisper Tiny",
    "description": "Whisper Tiny speech-to-text.",
    "filename": "whisper-tiny-Q8_0.gguf",
    "size": 45981088,
    "sha256": "325b9c7997cd1eff81ef709d55766565e71be696130cc3a3d444713798706834",
    "license": "apache-2.0",
    "languages": [
      "af",
      "am",
      "ar",
      "as",
      "az",
      "ba",
      "be",
      "bg",
      "bn",
      "bo",
      "br",
      "bs",
      "ca",
      "cs",
      "cy",
      "da",
      "de",
      "el",
      "en",
      "es",
      "et",
      "eu",
      "fa",
      "fi",
      "fo",
      "fr",
      "gl",
      "gu",
      "haw",
      "ha",
      "he",
      "hi",
      "hr",
      "ht",
      "hu",
      "hy",
      "id",
      "is",
      "it",
      "ja",
      "jw",
      "ka",
      "kk",
      "km",
      "kn",
      "ko",
      "la",
      "lb",
      "ln",
      "lo",
      "lt",
      "lv",
      "mg",
      "mi",
      "mk",
      "ml",
      "mn",
      "mr",
      "ms",
      "mt",
      "my",
      "ne",
      "nl",
      "nn",
      "no",
      "oc",
      "pa",
      "pl",
      "ps",
      "pt",
      "ro",
      "ru",
      "sa",
      "sd",
      "si",
      "sk",
      "sl",
      "sn",
      "so",
      "sq",
      "sr",
      "su",
      "sv",
      "sw",
      "ta",
      "te",
      "tg",
      "th",
      "tk",
      "tl",
      "tr",
      "tt",
      "uk",
      "ur",
      "uz",
      "vi",
      "yi",
      "yo",
      "zh"
    ],
    "benchmark": {
      "accuracy": {
        "af": {
          "grade": "F",
          "errorPercent": 95.3
        },
        "am": {
          "grade": "F",
          "errorPercent": 122.14
        },
        "ar": {
          "grade": "F",
          "errorPercent": 67.48
        },
        "as": {
          "grade": "F",
          "errorPercent": 100.56
        },
        "az": {
          "grade": "F",
          "errorPercent": 94.73
        },
        "be": {
          "grade": "F",
          "errorPercent": 96.03
        },
        "bg": {
          "grade": "F",
          "errorPercent": 84.87
        },
        "bn": {
          "grade": "F",
          "errorPercent": 100.37
        },
        "bs": {
          "grade": "F",
          "errorPercent": 87.22
        },
        "ca": {
          "grade": "F",
          "errorPercent": 46.33
        },
        "cs": {
          "grade": "F",
          "errorPercent": 87.17
        },
        "cy": {
          "grade": "F",
          "errorPercent": 116.68
        },
        "da": {
          "grade": "F",
          "errorPercent": 88.42
        },
        "de": {
          "grade": "F",
          "errorPercent": 31.56
        },
        "el": {
          "grade": "F",
          "errorPercent": 77.76
        },
        "en": {
          "grade": "C",
          "errorPercent": 13.84
        },
        "es": {
          "grade": "C-",
          "errorPercent": 18.95
        },
        "et": {
          "grade": "F",
          "errorPercent": 101.33
        },
        "fa": {
          "grade": "F",
          "errorPercent": 100.18
        },
        "fi": {
          "grade": "F",
          "errorPercent": 68.58
        },
        "fr": {
          "grade": "F",
          "errorPercent": 44.19
        },
        "gl": {
          "grade": "F",
          "errorPercent": 59.44
        },
        "gu": {
          "grade": "F",
          "errorPercent": 100.26
        },
        "ha": {
          "grade": "F",
          "errorPercent": 105.17
        },
        "he": {
          "grade": "F",
          "errorPercent": 77.35
        },
        "hi": {
          "grade": "F",
          "errorPercent": 101.52
        },
        "hr": {
          "grade": "F",
          "errorPercent": 84.36
        },
        "hu": {
          "grade": "F",
          "errorPercent": 90.54
        },
        "hy": {
          "grade": "F",
          "errorPercent": 110.5
        },
        "id": {
          "grade": "F",
          "errorPercent": 60.49
        },
        "is": {
          "grade": "F",
          "errorPercent": 115.88
        },
        "it": {
          "grade": "F",
          "errorPercent": 31.24
        },
        "ja": {
          "grade": "F",
          "errorPercent": 39.38
        },
        "jw": {
          "grade": "F",
          "errorPercent": 106.07
        },
        "ka": {
          "grade": "F",
          "errorPercent": 110.34
        },
        "kk": {
          "grade": "F",
          "errorPercent": 136.56
        },
        "km": {
          "grade": "F",
          "errorPercent": 111.78
        },
        "kn": {
          "grade": "F",
          "errorPercent": 100.32
        },
        "ko": {
          "grade": "C-",
          "errorPercent": 19.07
        },
        "lb": {
          "grade": "F",
          "errorPercent": 99.69
        },
        "ln": {
          "grade": "F",
          "errorPercent": 103.55
        },
        "lo": {
          "grade": "F",
          "errorPercent": 105.48
        },
        "lt": {
          "grade": "F",
          "errorPercent": 105
        },
        "lv": {
          "grade": "F",
          "errorPercent": 95.98
        },
        "mi": {
          "grade": "F",
          "errorPercent": 96.27
        },
        "mk": {
          "grade": "F",
          "errorPercent": 78.61
        },
        "ml": {
          "grade": "F",
          "errorPercent": 100.03
        },
        "mn": {
          "grade": "F",
          "errorPercent": 110.21
        },
        "mr": {
          "grade": "F",
          "errorPercent": 100.82
        },
        "ms": {
          "grade": "F",
          "errorPercent": 62.17
        },
        "mt": {
          "grade": "F",
          "errorPercent": 99.85
        },
        "my": {
          "grade": "F",
          "errorPercent": 108.53
        },
        "ne": {
          "grade": "F",
          "errorPercent": 101.3
        },
        "nl": {
          "grade": "F",
          "errorPercent": 54.86
        },
        "no": {
          "grade": "F",
          "errorPercent": 67.36
        },
        "oc": {
          "grade": "F",
          "errorPercent": 96.44
        },
        "pa": {
          "grade": "F",
          "errorPercent": 100.54
        },
        "pl": {
          "grade": "F",
          "errorPercent": 54.22
        },
        "ps": {
          "grade": "F",
          "errorPercent": 101.04
        },
        "pt": {
          "grade": "D",
          "errorPercent": 24.07
        },
        "ro": {
          "grade": "F",
          "errorPercent": 82.43
        },
        "ru": {
          "grade": "F",
          "errorPercent": 35.64
        },
        "sd": {
          "grade": "F",
          "errorPercent": 105.42
        },
        "sk": {
          "grade": "F",
          "errorPercent": 82.2
        },
        "sl": {
          "grade": "F",
          "errorPercent": 91.29
        },
        "sn": {
          "grade": "F",
          "errorPercent": 118.33
        },
        "so": {
          "grade": "F",
          "errorPercent": 105.31
        },
        "sr": {
          "grade": "F",
          "errorPercent": 89.2
        },
        "sv": {
          "grade": "F",
          "errorPercent": 59.36
        },
        "sw": {
          "grade": "F",
          "errorPercent": 99.96
        },
        "ta": {
          "grade": "F",
          "errorPercent": 87.46
        },
        "te": {
          "grade": "F",
          "errorPercent": 101.18
        },
        "tg": {
          "grade": "F",
          "errorPercent": 102.39
        },
        "th": {
          "grade": "F",
          "errorPercent": 54.82
        },
        "tl": {
          "grade": "F",
          "errorPercent": 70.63
        },
        "tr": {
          "grade": "F",
          "errorPercent": 47.98
        },
        "uk": {
          "grade": "F",
          "errorPercent": 57.49
        },
        "ur": {
          "grade": "F",
          "errorPercent": 71.42
        },
        "uz": {
          "grade": "F",
          "errorPercent": 103.19
        },
        "vi": {
          "grade": "F",
          "errorPercent": 64.49
        },
        "yo": {
          "grade": "F",
          "errorPercent": 102.29
        },
        "zh": {
          "grade": "F",
          "errorPercent": 41.91
        }
      },
      "secondsPer30s": {
        "cpu": 0.7546220601182241,
        "accelerated": 0.696217219772569
      }
    },
    "recommended": false,
    "supportsStreaming": false,
    "supportsLanguageDetection": true,
    "supportsTranslation": true
  }
]
