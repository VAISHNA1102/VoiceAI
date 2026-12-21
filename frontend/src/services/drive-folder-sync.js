import { apiClient } from './api'

export async function fetchDriveFolderStatus() {
  const response = await apiClient.get('/drive-folders')
  const status = response.data?.data
  if (!status || !Array.isArray(status.connections)) {
    throw new Error('Invalid Drive folder status response.')
  }
  return status
}

export async function connectDriveFolder(folderUrl) {
  const response = await apiClient.post('/drive-folders', { folderUrl })
  const data = response.data?.data
  if (!data?.connection || !data?.result) {
    throw new Error('Invalid Drive folder sync response.')
  }
  return data
}

export async function syncDriveFolder(connectionId) {
  const response = await apiClient.post(
    `/drive-folders/${encodeURIComponent(connectionId)}/sync`,
  )
  const data = response.data?.data
  if (!data?.connection || !data?.result) {
    throw new Error('Invalid Drive folder sync response.')
  }
  return data
}
