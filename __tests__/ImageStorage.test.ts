import RNFS from 'react-native-fs';
import ImageResizer from '@bam.tech/react-native-image-resizer';
import {
  toImageUri,
  deleteImageAtPath,
  compressAndSaveImage,
  hasTransactionImage,
  cleanupOrphanedImages,
  deleteTransactionImage,
} from '../src/utils/imageStorage';

describe('imageStorage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('toImageUri converts bare absolute paths to file:// URIs and preserves schemes', () => {
    expect(toImageUri('')).toBe('');
    expect(toImageUri('/mock/docs/receipt.jpg')).toBe('file:///mock/docs/receipt.jpg');
    expect(toImageUri('file:///mock/docs/receipt.jpg')).toBe('file:///mock/docs/receipt.jpg');
    expect(toImageUri('content://media/external/images/12')).toBe('content://media/external/images/12');
    expect(toImageUri('https://example.com/receipt.jpg')).toBe('https://example.com/receipt.jpg');
  });

  it('compressAndSaveImage unlinks colliding target before moving and prefers result.path', async () => {
    (ImageResizer.createResizedImage as jest.Mock).mockResolvedValueOnce({
      uri: 'file:///cache/resized.jpg',
      path: '/cache/resized.jpg',
      size: 200,
    });
    (RNFS.exists as jest.Mock).mockResolvedValue(true);

    const saved = await compressAndSaveImage('file:///picked.jpg', 'tx-1');

    expect(RNFS.unlink).toHaveBeenCalledWith(
      '/mock/docs/transaction-images/originals/tx-1.jpg'
    );
    expect(RNFS.moveFile).toHaveBeenCalledWith(
      '/cache/resized.jpg',
      '/mock/docs/transaction-images/originals/tx-1.jpg'
    );
    expect(saved.originalPath).toBe('/mock/docs/transaction-images/originals/tx-1.jpg');
  });

  it('hasTransactionImage recognizes multi-image prefixed files when exact filename is absent', async () => {
    (RNFS.exists as jest.Mock).mockImplementation(async (p: string) =>
      p === '/mock/docs/transaction-images/originals'
    );
    (RNFS.readDir as jest.Mock).mockResolvedValueOnce([
      {
        name: 'tx-multi_170000_0.jpg',
        path: '/mock/docs/transaction-images/originals/tx-multi_170000_0.jpg',
      },
    ]);

    await expect(hasTransactionImage('tx-multi')).resolves.toBe(true);
    await expect(hasTransactionImage('tx-missing')).resolves.toBe(false);
  });

  it('cleanupOrphanedImages preserves valid multi-image attachments and deletes orphans cleanly', async () => {
    (RNFS.exists as jest.Mock).mockImplementation(async (p: string) =>
      p === '/mock/docs/transaction-images/originals'
    );
    (RNFS.readDir as jest.Mock).mockResolvedValueOnce([
      {
        name: 'tx-valid_170000_0.jpg',
        path: '/mock/docs/transaction-images/originals/tx-valid_170000_0.jpg',
      },
      {
        name: 'tx-orphan_0.jpg',
        path: '/mock/docs/transaction-images/originals/tx-orphan_0.jpg',
      },
    ]);

    const cleaned = await cleanupOrphanedImages(['tx-valid']);
    expect(cleaned).toBe(1);
    expect(RNFS.unlink).toHaveBeenCalledTimes(1);
    expect(RNFS.unlink).toHaveBeenCalledWith(
      '/mock/docs/transaction-images/originals/tx-orphan_0.jpg'
    );
  });

  it('deleteImageAtPath and deleteTransactionImage clean up stored local files safely', async () => {
    (RNFS.exists as jest.Mock).mockResolvedValue(true);
    (RNFS.readDir as jest.Mock).mockResolvedValue([
      {
        name: 'tx-del_0.jpg',
        path: '/mock/docs/transaction-images/originals/tx-del_0.jpg',
      },
    ]);

    await deleteImageAtPath('file:///mock/docs/custom.jpg');
    expect(RNFS.unlink).toHaveBeenCalledWith('/mock/docs/custom.jpg');

    await deleteImageAtPath('https://example.com/remote.jpg');
    await deleteTransactionImage('tx-del');
    expect(RNFS.unlink).toHaveBeenCalledWith(
      '/mock/docs/transaction-images/originals/tx-del_0.jpg'
    );
  });
});
