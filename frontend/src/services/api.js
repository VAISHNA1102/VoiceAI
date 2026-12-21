import axios from 'axios'

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api',
  headers: {
    'Content-Type': 'application/json',
  },
})

const OFFLINE_REQUEST_MESSAGE =
  'This action requires a connection. Reconnect and verify its status before trying again.'

apiClient.interceptors.request.use((config) => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const error = new Error(OFFLINE_REQUEST_MESSAGE)
    error.code = 'ERR_NETWORK'
    error.config = config
    return Promise.reject(error)
  }

  return config
})

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (
      typeof navigator !== 'undefined'
      && !navigator.onLine
      && error?.code === 'ERR_NETWORK'
    ) {
      error.message = OFFLINE_REQUEST_MESSAGE
    }

    return Promise.reject(error)
  },
)

export function setAuthToken(token) {
  if (token) {
    apiClient.defaults.headers.common.Authorization = `Bearer ${token}`
  } else {
    delete apiClient.defaults.headers.common.Authorization
  }
}
