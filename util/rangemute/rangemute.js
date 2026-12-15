(() => {
  const MIN_FREQUENCY = 20;
  const MAX_FREQUENCY = 20000;
  const SLIDER_STEPS = 1000;

  const lowInput = document.querySelector("#low-frequency");
  const highInput = document.querySelector("#high-frequency");
  const lowSlider = document.querySelector("#low-slider");
  const highSlider = document.querySelector("#high-slider");
  const rangeMessage = document.querySelector("#range-message");
  const status = document.querySelector("#status");
  const startButton = document.querySelector("#start-button");
  const stopButton = document.querySelector("#stop-button");

  let audioContext;
  let microphoneStream;
  let microphoneSource;
  let notchFilter;
  let starting = false;

  function frequencyToSlider(frequency) {
    const ratio = Math.log(frequency / MIN_FREQUENCY) /
      Math.log(MAX_FREQUENCY / MIN_FREQUENCY);
    return Math.round(ratio * SLIDER_STEPS);
  }

  function sliderToFrequency(value) {
    const ratio = Number(value) / SLIDER_STEPS;
    return Math.round(MIN_FREQUENCY * (MAX_FREQUENCY / MIN_FREQUENCY) ** ratio);
  }

  function applyRange() {
    const low = Number(lowInput.value);
    const high = Number(highInput.value);
    const valid = Number.isFinite(low) && Number.isFinite(high) &&
      low >= MIN_FREQUENCY && low <= MAX_FREQUENCY &&
      high >= MIN_FREQUENCY && high <= MAX_FREQUENCY && low < high;

    if (!valid) {
      rangeMessage.textContent = `Enter a range from ${MIN_FREQUENCY} to ${MAX_FREQUENCY} Hz, with the lower edge below the upper edge.`;
      return;
    }

    rangeMessage.textContent = "";
    lowSlider.value = frequencyToSlider(low);
    highSlider.value = frequencyToSlider(high);

    if (notchFilter) {
      const nyquist = audioContext.sampleRate / 2;
      const effectiveLow = Math.min(low, nyquist);
      const effectiveHigh = Math.min(high, nyquist);
      const center = (effectiveLow + effectiveHigh) / 2;
      const bandwidth = Math.max(effectiveHigh - effectiveLow, 1);
      notchFilter.frequency.setTargetAtTime(center, audioContext.currentTime, 0.015);
      notchFilter.Q.setTargetAtTime(center / bandwidth, audioContext.currentTime, 0.015);
    }
  }

  function setStatus(message) {
    status.textContent = message;
  }

  async function stopAudio() {
    stopButton.disabled = true;
    const contextToClose = audioContext;
    audioContext = undefined;

    if (microphoneStream) {
      microphoneStream.getTracks().forEach((track) => track.stop());
      microphoneStream = undefined;
    }
    if (microphoneSource) {
      microphoneSource.disconnect();
      microphoneSource = undefined;
    }
    if (notchFilter) {
      notchFilter.disconnect();
      notchFilter = undefined;
    }
    try {
      if (contextToClose) await contextToClose.close();
      setStatus("Microphone is off.");
    } finally {
      startButton.disabled = false;
    }
  }

  async function startAudio() {
    if (starting || audioContext) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("Microphone access is unavailable. Open this page over HTTPS or localhost in a supported browser.");
      return;
    }

    starting = true;
    startButton.disabled = true;
    setStatus("Waiting for microphone permission…");

    try {
      microphoneStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) {
        throw new Error("Web Audio is not supported by this browser.");
      }

      audioContext = new AudioContextClass();
      await audioContext.resume();
      microphoneSource = audioContext.createMediaStreamSource(microphoneStream);
      notchFilter = audioContext.createBiquadFilter();
      notchFilter.type = "notch";
      microphoneSource.connect(notchFilter);
      notchFilter.connect(audioContext.destination);
      applyRange();

      microphoneStream.getAudioTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          if (audioContext) {
            stopAudio().catch((error) => {
              setStatus(`Could not stop audio cleanly: ${error.message}`);
            });
          }
        }, { once: true });
      });

      stopButton.disabled = false;
      setStatus("Microphone is live. Filtered audio is playing through your speakers.");
    } catch (error) {
      let cleanupError;
      if (microphoneStream) {
        microphoneStream.getTracks().forEach((track) => track.stop());
        microphoneStream = undefined;
      }
      if (audioContext) {
        const contextToClose = audioContext;
        audioContext = undefined;
        try {
          await contextToClose.close();
        } catch (closeError) {
          cleanupError = closeError;
        }
      }
      microphoneSource = undefined;
      notchFilter = undefined;
      startButton.disabled = false;
      const cleanupMessage = cleanupError ? ` Cleanup also failed: ${cleanupError.message}` : "";
      setStatus(`Could not start microphone audio: ${error.message}.${cleanupMessage}`);
    } finally {
      starting = false;
    }
  }

  lowInput.addEventListener("input", applyRange);
  highInput.addEventListener("input", applyRange);
  lowSlider.addEventListener("input", () => {
    lowInput.value = sliderToFrequency(lowSlider.value);
    applyRange();
  });
  highSlider.addEventListener("input", () => {
    highInput.value = sliderToFrequency(highSlider.value);
    applyRange();
  });
  startButton.addEventListener("click", startAudio);
  stopButton.addEventListener("click", () => {
    stopAudio().catch((error) => {
      setStatus(`Could not stop audio cleanly: ${error.message}`);
    });
  });

  applyRange();
})();
