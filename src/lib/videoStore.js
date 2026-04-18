const DATABASE_NAME = 'sharevid'
const DATABASE_VERSION = 1
const STORE_NAME = 'videos'

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION)

    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const videoStore = database.createObjectStore(STORE_NAME, {
          keyPath: 'id',
        })
        videoStore.createIndex('createdAt', 'createdAt', { unique: false })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      reject(request.error || new Error('Could not open local video database.'))
    }
  })
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      reject(request.error || new Error('A database request failed.'))
    }
  })
}

function waitForTransaction(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => {
      reject(transaction.error || new Error('Database transaction was aborted.'))
    }
    transaction.onerror = () => {
      reject(transaction.error || new Error('Database transaction failed.'))
    }
  })
}

export async function getVideos() {
  const database = await openDatabase()
  try {
    const transaction = database.transaction(STORE_NAME, 'readonly')
    const request = transaction.objectStore(STORE_NAME).getAll()
    const videos = await requestToPromise(request)
    await waitForTransaction(transaction)
    return Array.isArray(videos) ? videos : []
  } finally {
    database.close()
  }
}

export async function addVideo(videoRecord) {
  const database = await openDatabase()
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const request = transaction.objectStore(STORE_NAME).put(videoRecord)
    await requestToPromise(request)
    await waitForTransaction(transaction)
    return videoRecord
  } finally {
    database.close()
  }
}

export async function deleteVideo(videoId) {
  const database = await openDatabase()
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite')
    const request = transaction.objectStore(STORE_NAME).delete(videoId)
    await requestToPromise(request)
    await waitForTransaction(transaction)
  } finally {
    database.close()
  }
}
