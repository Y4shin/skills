package other

import "example.com/fixture/pkg/cache"

func Get() string {
	return "other"
}

func Exercise(c *cache.Cache) string {
	return c.Get() + helperNamed()
}
