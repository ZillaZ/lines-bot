import express from 'express';
import fs from 'fs/promises';

const app = express();
const PORT = 3000;

app.use(express.json());

app.post('/update-cookies', async (req, res) => {
  const receivedCookies = req.body;

  if (!receivedCookies || !Array.isArray(receivedCookies)) {
    return res.status(400).send('Bad request: Cookies must be a JSON array.');
  }

  const cookies = receivedCookies.map(cookie => {
    if (cookie && typeof cookie === 'object' && cookie.partitionKey === null) {
      const { partitionKey, ...restOfCookie } = cookie;
      return restOfCookie; // Return the new object without the partitionKey.
    }
    return cookie;
  });

  try {
    await fs.writeFile('tiktok-cookies.json', JSON.stringify(cookies, null, 2));
    console.log(`[${new Date().toISOString()}] tiktok-cookies.json has been updated successfully.`);
    res.status(200).send('Cookies updated successfully.');
  } catch (error) {
    console.error('Error writing cookie file:', error);
    res.status(500).send('Internal server error.');
  }
});

app.listen(PORT, () => {
  console.log(`🍪 Cookie server listening on http://localhost:${PORT}`);
});
