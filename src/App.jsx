import { useEffect, useMemo, useRef, useState } from 'react'
import { addVideo, deleteVideo, getVideos } from './lib/videoStore'
import './App.css'

const MAX_VIDEO_SIZE_MB = 500
const MAX_VIDEO_SIZE_BYTES = MAX_VIDEO_SIZE_MB * 1024 * 1024

const timestampFormatter = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatFileSize(bytes) {
  if (bytes < 1024) {
    return `${bytes} B`
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function stripExtension(fileName) {
  return fileName.replace(/\.[^./\\]+$/, '')
}

function toUiVideo(storedVideo) {
  return {
    ...storedVideo,
    url: URL.createObjectURL(storedVideo.fileData),
  }
}

function revokeVideoUrls(videoItems) {
  videoItems.forEach((video) => {
    if (video.url) {
      URL.revokeObjectURL(video.url)
    }
  })
}

function App() {
  const [videos, setVideos] = useState([])
  const [selectedVideoId, setSelectedVideoId] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [shouldAutoPlay, setShouldAutoPlay] = useState(false)
  const [fileToUpload, setFileToUpload] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [formValues, setFormValues] = useState({
    title: '',
    uploader: '',
    description: '',
  })

  const fileInputRef = useRef(null)
  const mainVideoRef = useRef(null)
  const videosRef = useRef([])

  useEffect(() => {
    videosRef.current = videos
  }, [videos])

  useEffect(() => {
    return () => {
      revokeVideoUrls(videosRef.current)
    }
  }, [])

  useEffect(() => {
    let isCancelled = false

    const loadStoredVideos = async () => {
      setErrorMessage('')
      try {
        if (!window.indexedDB) {
          throw new Error('This browser does not support local video storage.')
        }

        const storedVideos = await getVideos()
        if (isCancelled) {
          return
        }

        const orderedVideos = storedVideos
          .slice()
          .sort((a, b) => b.createdAt - a.createdAt)
          .map(toUiVideo)

        setVideos((currentVideos) => {
          revokeVideoUrls(currentVideos)
          return orderedVideos
        })
      } catch (error) {
        if (!isCancelled) {
          setErrorMessage(error?.message || 'Could not load saved videos.')
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false)
        }
      }
    }

    loadStoredVideos()

    return () => {
      isCancelled = true
    }
  }, [])

  const normalizedSearchQuery = useMemo(
    () => searchQuery.trim().toLowerCase(),
    [searchQuery],
  )

  const filteredVideos = useMemo(() => {
    if (!normalizedSearchQuery) {
      return videos
    }

    return videos.filter((video) => {
      const searchableText =
        `${video.title} ${video.uploader} ${video.description}`.toLowerCase()
      return searchableText.includes(normalizedSearchQuery)
    })
  }, [normalizedSearchQuery, videos])

  useEffect(() => {
    if (filteredVideos.length === 0) {
      if (selectedVideoId !== null) {
        setSelectedVideoId(null)
      }
      return
    }

    if (
      !selectedVideoId ||
      !filteredVideos.some((video) => video.id === selectedVideoId)
    ) {
      setSelectedVideoId(filteredVideos[0].id)
    }
  }, [filteredVideos, selectedVideoId])

  const activeVideo = useMemo(
    () => filteredVideos.find((video) => video.id === selectedVideoId) || null,
    [filteredVideos, selectedVideoId],
  )

  useEffect(() => {
    if (!shouldAutoPlay || !activeVideo) {
      return
    }

    const player = mainVideoRef.current
    if (!player) {
      return
    }

    const playPromise = player.play()
    if (playPromise?.catch) {
      playPromise.catch(() => {}).finally(() => {
        setShouldAutoPlay(false)
      })
      return
    }

    setShouldAutoPlay(false)
  }, [activeVideo, shouldAutoPlay])

  useEffect(() => {
    const handlePauseShortcut = (event) => {
      if (event.defaultPrevented || event.key.toLowerCase() !== 'p') {
        return
      }

      const target = event.target
      if (target instanceof HTMLElement) {
        const tagName = target.tagName
        const isTextInput =
          tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT'
        if (isTextInput || target.isContentEditable) {
          return
        }
      }

      const player = mainVideoRef.current
      if (!player) {
        return
      }

      if (!player.paused && !player.ended) {
        event.preventDefault()
        player.pause()
      }
    }

    window.addEventListener('keydown', handlePauseShortcut)
    return () => {
      window.removeEventListener('keydown', handlePauseShortcut)
    }
  }, [])

  const handleTextChange = (event) => {
    const { name, value } = event.target
    setFormValues((currentValues) => ({
      ...currentValues,
      [name]: value,
    }))
  }

  const handleFileChange = (event) => {
    const nextFile = event.target.files?.[0] || null

    if (!nextFile) {
      setFileToUpload(null)
      return
    }

    if (!nextFile.type.startsWith('video/')) {
      setErrorMessage('Please choose a valid video file.')
      event.target.value = ''
      setFileToUpload(null)
      return
    }

    if (nextFile.size > MAX_VIDEO_SIZE_BYTES) {
      setErrorMessage(`Please choose a video smaller than ${MAX_VIDEO_SIZE_MB} MB.`)
      event.target.value = ''
      setFileToUpload(null)
      return
    }

    setErrorMessage('')
    setFileToUpload(nextFile)

    setFormValues((currentValues) => {
      if (currentValues.title.trim()) {
        return currentValues
      }
      return {
        ...currentValues,
        title: stripExtension(nextFile.name),
      }
    })
  }

  const handlePostVideo = async (event) => {
    event.preventDefault()
    if (isSubmitting) {
      return
    }

    setErrorMessage('')

    if (!fileToUpload) {
      setErrorMessage('Choose a video file before posting.')
      return
    }

    if (!fileToUpload.type.startsWith('video/')) {
      setErrorMessage('Only video files can be posted.')
      return
    }

    if (fileToUpload.size > MAX_VIDEO_SIZE_BYTES) {
      setErrorMessage(`Please choose a video smaller than ${MAX_VIDEO_SIZE_MB} MB.`)
      return
    }

    const title = formValues.title.trim() || stripExtension(fileToUpload.name)
    const uploader = formValues.uploader.trim() || 'Guest Creator'
    const description = formValues.description.trim()

    const storedVideo = {
      id: crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      title,
      uploader,
      description,
      createdAt: Date.now(),
      sizeBytes: fileToUpload.size,
      mimeType: fileToUpload.type,
      fileData: fileToUpload,
    }

    setIsSubmitting(true)
    try {
      await addVideo(storedVideo)
      const postedVideo = toUiVideo(storedVideo)
      setVideos((currentVideos) => [postedVideo, ...currentVideos])
      setSelectedVideoId(postedVideo.id)

      setFormValues({
        title: '',
        uploader: '',
        description: '',
      })
      setFileToUpload(null)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    } catch (error) {
      setErrorMessage(error?.message || 'Video could not be posted.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDeleteVideo = async (videoId) => {
    const videoToDelete = videos.find((video) => video.id === videoId)
    if (!videoToDelete) {
      return
    }

    const shouldDelete = window.confirm(`Delete "${videoToDelete.title}"?`)
    if (!shouldDelete) {
      return
    }

    setErrorMessage('')

    try {
      await deleteVideo(videoId)
      setVideos((currentVideos) => {
        const removedVideo = currentVideos.find((video) => video.id === videoId)
        if (removedVideo?.url) {
          URL.revokeObjectURL(removedVideo.url)
        }

        return currentVideos.filter((video) => video.id !== videoId)
      })
    } catch (error) {
      setErrorMessage(error?.message || 'Video could not be deleted.')
    }
  }

  const handleSelectVideo = (videoId) => {
    if (videoId === selectedVideoId) {
      const player = mainVideoRef.current
      if (player) {
        const playPromise = player.play()
        if (playPromise?.catch) {
          playPromise.catch(() => {})
        }
      }
      return
    }

    setSelectedVideoId(videoId)
    setShouldAutoPlay(true)
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <p className="eyebrow">Community upload space</p>
          <h1>ShareVid</h1>
          <p className="subtitle">
            A YouTube-style wall that starts empty. Every video in this feed is posted
            by users from their own files.
          </p>
        </div>
        <div className="stats-card">
          <strong>{videos.length}</strong>
          <span>{videos.length === 1 ? 'video posted' : 'videos posted'}</span>
        </div>
      </header>

      {errorMessage ? (
        <p className="status-error" role="alert">
          {errorMessage}
        </p>
      ) : null}

      <main className="layout">
        <section className="player-panel">
          <h2>Now watching</h2>

          {isLoading ? (
            <p className="panel-note">Loading uploaded videos...</p>
          ) : activeVideo ? (
            <>
              <div className="player-frame">
                <video
                  key={activeVideo.id}
                  ref={mainVideoRef}
                  controls
                  playsInline
                  preload="metadata"
                >
                  <source src={activeVideo.url} type={activeVideo.mimeType} />
                  Your browser cannot play this video.
                </video>
              </div>

              <div className="video-meta">
                <h3>{activeVideo.title}</h3>
                <p className="video-byline">
                  {activeVideo.uploader} |{' '}
                  {timestampFormatter.format(new Date(activeVideo.createdAt))} |{' '}
                  {formatFileSize(activeVideo.sizeBytes)}
                </p>
                <p className={`video-description${activeVideo.description ? '' : ' empty'}`}>
                  {activeVideo.description || 'No description for this video yet.'}
                </p>
              </div>
            </>
          ) : (
            <div className="empty-player">
              {videos.length === 0 ? (
                <>
                  <p className="panel-note">No uploads yet.</p>
                  <p>Use the form to post the first video from your files.</p>
                </>
              ) : (
                <>
                  <p className="panel-note">No videos match your search.</p>
                  <p>Try a different keyword or clear the search.</p>
                </>
              )}
            </div>
          )}
        </section>

        <aside className="upload-panel">
          <h2>Post a video</h2>
          <form className="upload-form" onSubmit={handlePostVideo}>
            <label className="field file-field">
              <span>Video file</span>
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*"
                onChange={handleFileChange}
                required
              />
              <small className="file-help">Max size: {MAX_VIDEO_SIZE_MB} MB</small>
            </label>

            <label className="field">
              <span>Title</span>
              <input
                name="title"
                value={formValues.title}
                onChange={handleTextChange}
                placeholder="Give your video a title"
                maxLength={120}
              />
            </label>

            <label className="field">
              <span>Uploader name</span>
              <input
                name="uploader"
                value={formValues.uploader}
                onChange={handleTextChange}
                placeholder="Creator name"
                maxLength={60}
              />
            </label>

            <label className="field">
              <span>Description</span>
              <textarea
                name="description"
                value={formValues.description}
                onChange={handleTextChange}
                rows={4}
                placeholder="Tell people what this video is about"
                maxLength={500}
              />
            </label>

            <button className="submit-btn" type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Posting...' : 'Post Video'}
            </button>
          </form>
          <p className="upload-note">
            This app does not include pre-uploaded content. The feed only shows user
            submissions.
          </p>
        </aside>
      </main>

      <section className="feed-panel">
        <div className="feed-header">
          <h2>Latest uploads</h2>
          <p>
            {videos.length === 0
              ? 'No videos yet'
              : normalizedSearchQuery
                ? `${filteredVideos.length} ${
                    filteredVideos.length === 1 ? 'match' : 'matches'
                  }`
                : `${videos.length} ${videos.length === 1 ? 'upload' : 'uploads'}`}
          </p>
        </div>

        <div className="feed-tools">
          <label className="search-field" htmlFor="video-search">
            <span>Search videos</span>
            <input
              id="video-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search by title, creator, or description"
            />
          </label>
          {searchQuery ? (
            <button
              type="button"
              className="clear-search-btn"
              onClick={() => setSearchQuery('')}
            >
              Clear
            </button>
          ) : null}
        </div>

        {!isLoading && videos.length === 0 ? (
          <div className="empty-feed">
            <p>Nothing has been posted yet.</p>
            <p>Upload a video above and it will appear here.</p>
          </div>
        ) : !isLoading && filteredVideos.length === 0 ? (
          <div className="empty-feed">
            <p>No uploads matched your search.</p>
            <p>Try another keyword or clear the search bar.</p>
          </div>
        ) : (
          <ul className="video-grid">
            {filteredVideos.map((video) => (
              <li
                key={video.id}
                className={`video-card${video.id === selectedVideoId ? ' is-active' : ''}`}
              >
                <button
                  type="button"
                  className="video-select"
                  onClick={() => handleSelectVideo(video.id)}
                >
                  <div className="preview-wrap">
                    <video muted playsInline preload="metadata">
                      <source src={video.url} type={video.mimeType} />
                    </video>
                  </div>
                  <p className="card-title">{video.title}</p>
                  <p className="card-meta">{video.uploader}</p>
                  <p className="card-meta">
                    {timestampFormatter.format(new Date(video.createdAt))}
                  </p>
                  <p className="card-meta">{formatFileSize(video.sizeBytes)}</p>
                </button>
                <button
                  className="delete-btn"
                  type="button"
                  onClick={() => handleDeleteVideo(video.id)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export default App
