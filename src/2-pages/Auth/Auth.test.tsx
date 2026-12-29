import '@testing-library/jest-dom/vitest'
import { configureStore } from '@reduxjs/toolkit'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  accountApi,
  AccountError,
  signedInStorage,
} from '@/6-shared/api/account'
import { tokenStorage } from '@/6-shared/api/tokenStorage'
import { i18n } from '@/6-shared/localization'
import { OverlayHost } from '@/6-shared/overlays'
import { TooltipProvider } from '@/6-shared/ui/kit/Tooltip'
import { setToken } from '@/store/token'
import { rootReducer } from '@/store/rootReducer'
import Auth from './index'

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
  tokenStorage.clear()
  signedInStorage.set(false)
})

const renderLanding = () => renderAuth().user

function renderAuth() {
  const store = configureStore({ reducer: rootReducer })
  render(
    <Provider store={store}>
      <MemoryRouter>
        <TooltipProvider>
          <OverlayHost>
            <Auth />
          </OverlayHost>
        </TooltipProvider>
      </MemoryRouter>
    </Provider>
  )
  return { user: userEvent.setup(), store }
}

it('signs in with the login and password of the site', async () => {
  const logIn = vi
    .spyOn(accountApi, 'logIn')
    .mockRejectedValueOnce(new AccountError('denied'))
    .mockResolvedValue({ token: 'saved-token', endpoint: 'app' })
  const { user, store } = renderAuth()
  const submit = screen.getByRole('button', { name: 'Войти' })
  expect(submit).toBeDisabled()
  await user.type(screen.getByLabelText('Логин'), 'owner')
  await user.type(screen.getByLabelText('Пароль'), 'long password')
  await user.click(submit)
  expect(await screen.findByText('Неверный логин или пароль.')).toBeVisible()
  expect(store.getState().account.signedIn).toBe(false)

  await user.click(submit)
  await waitFor(() => expect(store.getState().account.signedIn).toBe(true))
  expect(logIn).toHaveBeenLastCalledWith('owner', 'long password')
  expect(store.getState().token).toBe('saved-token')
})

it('sets the first login and password with the setup code', async () => {
  vi.spyOn(accountApi, 'logIn').mockRejectedValue(
    new AccountError('not_configured')
  )
  const setUp = vi
    .spyOn(accountApi, 'setUp')
    .mockRejectedValueOnce(new AccountError('denied'))
    .mockResolvedValue({ token: null, endpoint: 'ru' })
  const { user, store } = renderAuth()
  await user.type(screen.getByLabelText('Логин'), 'owner')
  await user.type(screen.getByLabelText('Пароль'), 'long password')
  await user.click(screen.getByRole('button', { name: 'Войти' }))

  await user.type(await screen.findByLabelText('Код настройки'), 'setup-code')
  const save = screen.getByRole('button', { name: 'Сохранить и войти' })
  await user.type(screen.getByLabelText('Пароль ещё раз'), 'long')
  expect(screen.getByText('Пароли не совпадают.')).toBeVisible()
  expect(save).toBeDisabled()
  await user.type(screen.getByLabelText('Пароль ещё раз'), ' password')
  await user.click(save)
  expect(await screen.findByText('Неверный код настройки.')).toBeVisible()

  await user.click(save)
  await waitFor(() => expect(store.getState().account.signedIn).toBe(true))
  expect(setUp).toHaveBeenLastCalledWith('setup-code', 'owner', 'long password')
})

it('switches the language', async () => {
  const user = renderLanding()
  const english = screen.getByRole('button', { name: 'Switch to English' })
  expect(english).toHaveTextContent('EN')
  await user.click(english)
  expect(localStorage.getItem('language')).toBe('en')
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await user.click(
    screen.getByRole('button', { name: 'Переключить на русский' })
  )
  expect(localStorage.getItem('language')).toBe('ru')
})

it('offers no demo over data that waits for its owner', () => {
  const { store } = renderAuth()
  expect(screen.getByRole('button', { name: 'Демо' })).toBeVisible()
  act(() => void store.dispatch(setToken('previous-token')))
  expect(screen.queryByRole('button', { name: 'Демо' })).toBeNull()
})

it('offers the opposite theme and toggles the shared theme manager', async () => {
  const user = renderLanding()
  await user.click(screen.getByRole('button', { name: 'Тёмная тема' }))
  expect(window.themeManager!.getTheme()).toBe('dark')
  await user.click(screen.getByRole('button', { name: 'Светлая тема' }))
  expect(window.themeManager!.getTheme()).toBe('light')
  expect(screen.getByRole('button', { name: 'Тёмная тема' })).toBeVisible()
})
