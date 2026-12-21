import '@testing-library/jest-dom/vitest'
import { configureStore } from '@reduxjs/toolkit'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DiffRequestError, zenmoney } from '@/6-shared/api/zenmoney'
import { tokenStorage } from '@/6-shared/api/tokenStorage'
import { i18n } from '@/6-shared/localization'
import { TooltipProvider } from '@/6-shared/ui/kit/Tooltip'
import { rootReducer } from '@/store/rootReducer'
import Auth from './index'

vi.mock('@/6-shared/config', async importActual => ({
  ...(await importActual<object>()),
  hasOAuth: true,
}))
// jsdom has no IndexedDB, and the first sync is covered elsewhere.
vi.mock('@/4-features/localData', () => ({
  clearLocalData: () => async () => {},
}))
vi.mock('@/4-features/sync', () => ({ refreshData: () => () => {} }))
vi.mock('./CurrencyBackground/CurrencyBackground', () => ({
  CurrencyBackground: () => null,
}))

beforeEach(async () => {
  await i18n.changeLanguage('ru-RU')
  vi.spyOn(zenmoney, 'authorize').mockResolvedValue(null)
  let mode: 'light' | 'dark' = 'light'
  const listeners = new Set<() => void>()
  window.themeManager = {
    getTheme: () => mode,
    toggle: () => {
      mode = mode === 'light' ? 'dark' : 'light'
      listeners.forEach(listener => listener())
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete window.themeManager
  localStorage.removeItem('language')
})

const renderLanding = () => renderAuth().user

function renderAuth() {
  const store = configureStore({ reducer: rootReducer })
  render(
    <Provider store={store}>
      <MemoryRouter>
        <TooltipProvider>
          <Auth />
        </TooltipProvider>
      </MemoryRouter>
    </Provider>
  )
  return { user: userEvent.setup(), store }
}

it('signs in through the server for the currently selected language', async () => {
  const user = renderLanding()
  await user.click(
    screen.getByRole('button', { name: 'Войти через Дзен-мани' })
  )
  expect(zenmoney.authorize).toHaveBeenLastCalledWith('ru')

  const english = screen.getByRole('button', { name: 'Switch to English' })
  expect(english).toHaveTextContent('EN')
  await user.click(english)
  expect(localStorage.getItem('language')).toBe('en')
  await user.click(
    screen.getByRole('button', { name: 'Sign in with Zenmoney' })
  )
  expect(zenmoney.authorize).toHaveBeenLastCalledWith('app')

  const russian = screen.getByRole('button', { name: 'Переключить на русский' })
  expect(russian).toHaveTextContent('RU')
  await user.click(russian)
  expect(localStorage.getItem('language')).toBe('ru')
  await user.click(
    screen.getByRole('button', { name: 'Войти через Дзен-мани' })
  )
  expect(zenmoney.authorize).toHaveBeenLastCalledWith('ru')
  expect(zenmoney.authorize).toHaveBeenCalledTimes(3)
})

it('checks a token before replacing the session', async () => {
  const fetchDiff = vi
    .spyOn(zenmoney, 'fetchDiff')
    .mockRejectedValueOnce(new DiffRequestError('Denied', 401))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValue({ serverTimestamp: 1 })
  const { user, store } = renderAuth()
  const submit = screen.getByRole('button', { name: 'Войти' })
  expect(submit).toBeDisabled()
  await user.type(screen.getByLabelText('Токен Дзен-мани'), ' secret ')
  await user.click(submit)
  expect(
    await screen.findByText('Дзен-мани не принял этот токен.')
  ).toBeVisible()
  await user.click(submit)
  expect(
    await screen.findByText(/Не удалось связаться с Дзен-мани/)
  ).toBeVisible()
  expect(store.getState().token).toBeNull()

  await user.click(submit)
  await waitFor(() => expect(store.getState().token).toBe('secret'))
  expect(fetchDiff).toHaveBeenCalledWith('secret', 'ru', {
    serverTimestamp: expect.any(Number),
  })
  tokenStorage.clear()
})

it('offers the opposite theme and toggles the shared theme manager', async () => {
  const user = renderLanding()
  await user.click(screen.getByRole('button', { name: 'Тёмная тема' }))
  expect(window.themeManager!.getTheme()).toBe('dark')
  await user.click(screen.getByRole('button', { name: 'Светлая тема' }))
  expect(window.themeManager!.getTheme()).toBe('light')
  expect(screen.getByRole('button', { name: 'Тёмная тема' })).toBeVisible()
})
