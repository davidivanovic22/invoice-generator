import { fireEvent, render, screen } from '@testing-library/react';
import { SignatureDialog } from './SignatureDialog';

jest.mock('./ImageInputs', () => ({
  SignaturePad: ({ value, onChange }: { value: string; onChange: (value: string) => void }) =>
    <input aria-label="Signature image" value={value} onChange={event => onChange(event.target.value)} />
}));

test('signature changes and saving to the profile require applying the dialog', () => {
  const apply = jest.fn();
  const close = jest.fn();
  render(<SignatureDialog value="original" profileSignature="saved" onClose={close} onApply={apply} preview={signature => <div data-testid="preview">{signature}</div>} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'new-signature' } });
  expect(screen.getByTestId('preview')).toHaveTextContent('new-signature');
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Apply signature' }));
  expect(apply).toHaveBeenCalledWith('new-signature', true);
});

test('cancel discards pending changes', () => {
  const apply = jest.fn();
  const close = jest.fn();
  render(<SignatureDialog value="original" profileSignature="saved" onClose={close} onApply={apply} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'new-signature' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(close).toHaveBeenCalledTimes(1);
  expect(apply).not.toHaveBeenCalled();
});

test('empty signatures cannot be applied; a saved signature can be reused without updating the profile', () => {
  const apply = jest.fn();
  render(<SignatureDialog value="" profileSignature="saved" onClose={jest.fn()} onApply={apply} />);
  expect(screen.getByRole('button', { name: 'Apply signature' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Use saved signature' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply signature' }));
  expect(apply).toHaveBeenCalledWith('saved', false);
});

test('Escape closes the dialog and keyboard focus stays inside it', () => {
  const close = jest.fn();
  render(<SignatureDialog value="signature" profileSignature="signature" onClose={close} onApply={jest.fn()} />);
  const dialog = screen.getByRole('dialog');
  const first = screen.getByRole('textbox');
  const last = screen.getByRole('button', { name: 'Apply signature' });
  last.focus();
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(first).toHaveFocus();
  first.focus();
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(close).toHaveBeenCalledTimes(1);
});
