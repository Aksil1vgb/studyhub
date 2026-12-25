import type { ButtonHTMLAttributes, Ref } from 'react'

const styles = {
  primary: 'bg-primary text-on-primary hover:opacity-90',
  secondary: 'border border-line bg-page text-ink hover:bg-hover',
  quiet: 'text-soft hover:bg-hover hover:text-ink',
  danger: 'border border-danger text-danger hover:bg-hover',
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof styles
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant = 'secondary', className = '', type = 'button', ...props }: Props) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-3.5 font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${styles[variant]} ${className}`}
      {...props}
    />
  )
}
