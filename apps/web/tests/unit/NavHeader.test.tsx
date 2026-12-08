import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NavHeader } from '@/components/NavHeader';

let pathname = '/trade';

vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
// jsdom cannot navigate; the stand-in link keeps the click (and its handler) without it.
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    onClick,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void;
  }) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/useHealth', () => ({ useHealth: () => ({ indexedBlock: '9004269', latencyMs: 70 }) }));
vi.mock('@/components/WalletConnect', () => ({ WalletConnect: () => null }));
vi.mock('@/components/ChainGuard', () => ({ ChainGuard: () => null }));
vi.mock('@/components/GetStarted', () => ({ GetStarted: () => <div data-testid="get-started-mount" /> }));
vi.mock('@/components/TermsGate', () => ({ TermsGate: () => <div data-testid="terms-gate-mount" /> }));

beforeEach(() => {
  pathname = '/trade';
});

describe('<NavHeader>', () => {
  it('groups the block height the API sends as a decimal string', () => {
    render(<NavHeader />);
    expect(screen.getByTestId('chain-health')).toHaveTextContent('9,004,269');
  });

  it('leads the home link with the brand mark and names it by the wordmark', () => {
    render(<NavHeader />);
    const home = screen.getByTestId('wordmark');
    expect(home).toHaveAccessibleName('whitespace beta');
    expect(home.querySelector('svg.wordmark-mark[aria-hidden="true"]')).not.toBeNull();
  });

  it('marks the product as a beta beside its name, on every page', () => {
    for (const path of ['/', '/trade', '/portfolio']) {
      pathname = path;
      const { unmount } = render(<NavHeader />);
      expect(screen.getByTestId('wordmark')).toContainElement(screen.getByTestId('beta-tag'));
      expect(screen.getByTestId('beta-tag')).toHaveTextContent('beta');
      unmount();
    }
  });

  it('carries the first-connect dialogs on every page, the Terms before the setup guide', () => {
    for (const path of ['/', '/trade', '/faucet']) {
      pathname = path;
      const { unmount } = render(<NavHeader />);
      const terms = screen.getByTestId('terms-gate-mount');
      const setup = screen.getByTestId('get-started-mount');
      expect(terms.compareDocumentPosition(setup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      unmount();
    }
  });

  it('links the Terms and the Privacy Policy from the menu, and marks them active on their pages', () => {
    pathname = '/terms';
    render(<NavHeader />);
    expect(screen.getByTestId('nav-terms')).toHaveAttribute('href', '/terms');
    expect(screen.getByTestId('nav-privacy')).toHaveAttribute('href', '/privacy');
    expect(screen.getByTestId('nav-terms')).toHaveClass('active');
    expect(screen.getByTestId('nav-privacy')).not.toHaveClass('active');
  });

  it('links the WBT section and marks it active on both of its pages', () => {
    for (const page of ['/souls', '/burn']) {
      pathname = page;
      const { unmount } = render(<NavHeader />);
      expect(screen.getByTestId('nav-wbt')).toHaveAttribute('href', '/souls');
      expect(screen.getByTestId('nav-wbt')).toHaveClass('active');
      unmount();
    }
    pathname = '/trade';
    render(<NavHeader />);
    expect(screen.getByTestId('nav-wbt')).not.toHaveClass('active');
  });

  it('draws the header eclipse everywhere but the landing page', () => {
    const { rerender } = render(<NavHeader />);
    expect(screen.getByTestId('eclipse-backdrop')).toBeInTheDocument();
    pathname = '/';
    rerender(<NavHeader />);
    expect(screen.queryByTestId('eclipse-backdrop')).not.toBeInTheDocument();
  });

  it('opens and closes the phone menu from its button', () => {
    render(<NavHeader />);
    const button = screen.getByTestId('menu-button');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('site-nav')).not.toHaveClass('open');

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-label', 'Close menu');
    expect(screen.getByTestId('site-nav')).toHaveClass('open');

    fireEvent.click(button);
    expect(screen.getByTestId('site-nav')).not.toHaveClass('open');
  });

  it('closes the menu on Escape', () => {
    render(<NavHeader />);
    fireEvent.click(screen.getByTestId('menu-button'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByTestId('site-nav')).not.toHaveClass('open');
  });

  it('closes the menu when a link in it is followed', () => {
    render(<NavHeader />);
    fireEvent.click(screen.getByTestId('menu-button'));
    fireEvent.click(screen.getByTestId('nav-vaults'));
    expect(screen.getByTestId('site-nav')).not.toHaveClass('open');
  });

  it('closes the menu when the route changes under it', () => {
    const { rerender } = render(<NavHeader />);
    fireEvent.click(screen.getByTestId('menu-button'));
    pathname = '/portfolio';
    rerender(<NavHeader />);
    expect(screen.getByTestId('site-nav')).not.toHaveClass('open');
    expect(screen.getByTestId('nav-portfolio')).toHaveClass('active');
  });
});
