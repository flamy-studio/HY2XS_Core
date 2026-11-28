package middleware

import (
	"github.com/gin-gonic/gin"
	"net/http"
	"regexp"
)

func FilterHandler() gin.HandlerFunc {
	return func(c *gin.Context) {
		matched, err := regexp.MatchString(`(?i)fofa|shodan|curl|wget`, c.Request.UserAgent())
		if err != nil {
			c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{
				"code":    http.StatusInternalServerError,
				"type":    "no",
				"message": "Internal error",
				"data":    nil,
			})
			return
		}
		if matched {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"code":    http.StatusForbidden,
				"type":    "no",
				"message": "Forbidden: Scanning tools are not allowed",
				"data":    nil,
			})
			return
		}
		c.Next()
	}
}
