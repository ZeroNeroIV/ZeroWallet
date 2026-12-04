// Image storage and compression utility for transaction attachments
import RNFS from 'react-native-fs';
import ImageResizer from '@bam.tech/react-native-image-resizer';

// Directory paths for storing images
const IMAGES_DIR = `${RNFS.DocumentDirectoryPath}/transaction-images`;
const ORIGINALS_DIR = `${IMAGES_DIR}/originals`;
const THUMBNAILS_DIR = `${IMAGES_DIR}/thumbnails`;

/**
 * Normalize a stored filesystem path or URI into an Image-ready URI
 */
export const toImageUri = (pathOrUri: string): string => {
    if (!pathOrUri) return '';
    const trimmed = pathOrUri.trim();
    if (
        trimmed.startsWith('file://') ||
        trimmed.startsWith('content://') ||
        trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('data:')
    ) {
        return trimmed;
    }
    if (trimmed.startsWith('/')) {
        return `file://${trimmed}`;
    }
    return trimmed;
};

/**
 * Safely delete a specific image path on disk
 */
export const deleteImageAtPath = async (pathOrUri: string): Promise<void> => {
    if (!pathOrUri) return;
    if (
        pathOrUri.startsWith('http://') ||
        pathOrUri.startsWith('https://') ||
        pathOrUri.startsWith('content://') ||
        pathOrUri.startsWith('data:')
    ) {
        return;
    }
    try {
        const cleanPath = pathOrUri.replace(/^file:\/\//, '');
        if (await RNFS.exists(cleanPath)) {
            await RNFS.unlink(cleanPath);
        }
    } catch (error) {
        console.error('[ImageStorage] Error deleting image at path:', error);
    }
};

/**
 * Initialize image storage directories
 */
export const initializeImageStorage = async (): Promise<void> => {
    try {
        // Create directories if they don't exist
        const dirsToCreate = [IMAGES_DIR, ORIGINALS_DIR, THUMBNAILS_DIR];

        for (const dir of dirsToCreate) {
            const exists = await RNFS.exists(dir);
            if (!exists) {
                await RNFS.mkdir(dir);
                console.log('[ImageStorage] Created directory:', dir);
            }
        }
    } catch (error) {
        console.error('[ImageStorage] Error initializing directories:', error);
        throw error;
    }
};

/**
 * Compress and save transaction image
 * Creates both thumbnail and original quality versions
 */
export const compressAndSaveImage = async (
    imageUri: string,
    transactionId: string
): Promise<{ thumbnailPath: string; originalPath: string }> => {
    try {
        console.log('[ImageStorage] Processing image for transaction:', transactionId);

        // Ensure directories exist
        await initializeImageStorage();

        const originalPath = `${ORIGINALS_DIR}/${transactionId}.jpg`;

        // Save at full quality using ImageResizer (handles file:// and content:// URIs)
        const result = await ImageResizer.createResizedImage(
            imageUri,
            9999,
            9999,
            'JPEG',
            100,
            0,
            undefined,
            false,
            { mode: 'contain', onlyScaleDown: true }
        );

        const sourcePath = result.path || result.uri.replace(/^file:\/\//, '');
        if (await RNFS.exists(originalPath)) {
            await RNFS.unlink(originalPath);
        }

        await RNFS.moveFile(sourcePath, originalPath);
        console.log('[ImageStorage] Image saved:', originalPath);

        return { thumbnailPath: originalPath, originalPath };
    } catch (error) {
        console.error('[ImageStorage] Error compressing image:', error);
        throw error;
    }
};

/**
 * Delete transaction image files (single and multi-image prefixed files)
 */
export const deleteTransactionImage = async (transactionId: string): Promise<void> => {
    try {
        const thumbnailPath = `${THUMBNAILS_DIR}/${transactionId}.jpg`;
        const originalPath = `${ORIGINALS_DIR}/${transactionId}.jpg`;

        if (await RNFS.exists(thumbnailPath)) {
            await RNFS.unlink(thumbnailPath);
            console.log('[ImageStorage] Deleted thumbnail:', thumbnailPath);
        }

        if (await RNFS.exists(originalPath)) {
            await RNFS.unlink(originalPath);
            console.log('[ImageStorage] Deleted original:', originalPath);
        }

        for (const dir of [ORIGINALS_DIR, THUMBNAILS_DIR]) {
            if (await RNFS.exists(dir)) {
                const entries = await RNFS.readDir(dir);
                for (const file of entries) {
                    if (file.name.startsWith(`${transactionId}_`)) {
                        await RNFS.unlink(file.path);
                    }
                }
            }
        }
    } catch (error) {
        console.error('[ImageStorage] Error deleting image:', error);
        // Don't throw - deletion failures shouldn't block transactions
    }
};

/**
 * Get thumbnail path for a transaction
 */
export const getThumbnailPath = (transactionId: string): string => {
    return `${THUMBNAILS_DIR}/${transactionId}.jpg`;
};

/**
 * Get original image path for a transaction
 */
export const getOriginalPath = (transactionId: string): string => {
    return `${ORIGINALS_DIR}/${transactionId}.jpg`;
};

/**
 * Check if transaction has an image
 */
export const hasTransactionImage = async (transactionId: string): Promise<boolean> => {
    try {
        if (await RNFS.exists(getOriginalPath(transactionId))) return true;
        if (await RNFS.exists(getThumbnailPath(transactionId))) return true;

        if (await RNFS.exists(ORIGINALS_DIR)) {
            const entries = await RNFS.readDir(ORIGINALS_DIR);
            if (entries.some((f) => f.name.startsWith(`${transactionId}_`))) {
                return true;
            }
        }
        return false;
    } catch (error) {
        console.error('[ImageStorage] Error checking image existence:', error);
        return false;
    }
};

/**
 * Get image file info (size, dimensions, etc.)
 */
export const getImageInfo = async (
    path: string
): Promise<{ size: number; exists: boolean } | null> => {
    try {
        const cleanPath = path.replace(/^file:\/\//, '');
        const exists = await RNFS.exists(cleanPath);
        if (!exists) {
            return { size: 0, exists: false };
        }

        const stats = await RNFS.stat(cleanPath);
        return {
            size: stats.size,
            exists: true,
        };
    } catch (error) {
        console.error('[ImageStorage] Error getting image info:', error);
        return null;
    }
};

/**
 * Clean up orphaned images (images without corresponding transactions)
 * Preserves multi-image files named `<txId>_<index>.jpg` or `<txId>_<timestamp>_<index>.jpg`.
 */
export const cleanupOrphanedImages = async (
    validTransactionIds: string[]
): Promise<number> => {
    try {
        let cleanedCount = 0;
        const validSet = new Set(validTransactionIds);

        for (const dir of [THUMBNAILS_DIR, ORIGINALS_DIR]) {
            if (!(await RNFS.exists(dir))) continue;
            const files = await RNFS.readDir(dir);
            for (const file of files) {
                const nameWithoutExt = file.name.replace(/\.[^.]+$/, '');
                const baseId = nameWithoutExt.split('_')[0];
                if (!validSet.has(nameWithoutExt) && !validSet.has(baseId)) {
                    await RNFS.unlink(file.path);
                    cleanedCount++;
                }
            }
        }

        console.log('[ImageStorage] Cleaned up', cleanedCount, 'orphaned images');
        return cleanedCount;
    } catch (error) {
        console.error('[ImageStorage] Error cleaning up orphaned images:', error);
        return 0;
    }
};

/**
 * Get total storage used by transaction images
 */
export const getTotalImageStorageSize = async (): Promise<number> => {
    try {
        let totalSize = 0;

        for (const dir of [THUMBNAILS_DIR, ORIGINALS_DIR]) {
            if (!(await RNFS.exists(dir))) continue;
            const files = await RNFS.readDir(dir);
            for (const file of files) {
                const stats = await RNFS.stat(file.path);
                totalSize += stats.size;
            }
        }

        return totalSize;
    } catch (error) {
        console.error('[ImageStorage] Error calculating storage size:', error);
        return 0;
    }
};
